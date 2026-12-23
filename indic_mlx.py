"""Apple Silicon decoder for the pinned Indic Parler FP16 ONNX export."""
from collections import Counter
import numpy as np
import mlx.core as mx
import onnx


class Decoder:
    def __init__(self, folder, bits=8):
        self.bits=bits
        graph=onnx.load(str(folder/'decoder_model_fp16.onnx'),load_external_data=False).graph
        weights={t.name:t for t in graph.initializer}
        def load(name):
            t=weights[name]
            meta={x.key:x.value for x in t.external_data}
            if t.data_type!=10 or meta["location"]!="decoder_model_fp16.onnx.data":
                raise ValueError("Unrecognized weights")
            return np.memmap(folder/meta["location"],dtype="<f2",mode="r",offset=int(meta["offset"]),shape=tuple(t.dims))
        names=[n.input[1] for n in graph.node if n.op_type=="MatMul" and n.input[1] in weights]
        assert len(names)==241
        def linear(*ks):
            a=mx.array(np.ascontiguousarray(np.concatenate([load(names[k]) for k in ks],axis=1).T))
            w=mx.quantize(a,group_size=64,bits=bits)
            mx.eval(*w)
            return w
        self.emb=mx.array(np.stack([load(f"decoder.model.decoder.embed_tokens.{j}.weight") for j in range(9)]))
        self.pos=mx.array(load("decoder.model.decoder.embed_positions.weights"))
        self.prompts=load("embed_prompts.weight")
        def norm(prefix):
            return tuple(mx.array(load("decoder.model.decoder."+prefix+"."+k)) for k in ("weight","bias"))
        self.layers=[]
        for i in range(24):
            a=10*i
            norms=[norm(f"layers.{i}.{key}_layer_norm") for key in ("self_attn","encoder_attn","final")]
            self.layers.append((norms,linear(a,a+1,a+2),linear(a+3),linear(a+4),linear(a+5,a+6),linear(a+7),linear(a+8),linear(a+9)))
        self.head=linear(240)
        self.ln=norm("layer_norm")
        mx.eval(self.pos,self.emb)
        mx.clear_cache()

    def codes(self, text_ids, hidden, seed, limit):
        def project(x,w):
            return mx.quantized_matmul(x,*w,transpose=True,group_size=64,bits=self.bits)
        def heads(x):
            return x.reshape(1,-1,16,64).transpose(0,2,1,3)
        def attend(q,k,v,mask=None):
            y=mx.fast.scaled_dot_product_attention(heads(q),k,v,scale=0.125,mask=mask)
            return y.transpose(0,2,1,3).reshape(-1,1024)
        def norm(x,params):
            return mx.fast.layer_norm(x,*params,eps=1e-5)
        def gelu(x):
            return x*(0.5+0.5*mx.erf(x*0.70710678))
        gelu=mx.compile(gelu)
        hidden=mx.array(hidden[0],dtype=mx.float16)
        cross=[tuple(heads(h) for h in mx.split(project(hidden,l[4]),2,-1)) for l in self.layers]
        kv=[None]*24
        prompt=mx.array(self.prompts[text_ids])
        rng=mx.random.key(seed)
        books=mx.arange(9)
        tokens=mx.full((9,),1025,dtype=mx.int32)
        result=[]
        index=0
        for i in range(limit):
            x=mx.sum(self.emb[books,tokens],axis=0,keepdims=True)
            if i==0:
                x=mx.concatenate([prompt,x])
            x=x+self.pos[index:index+x.shape[0]]
            index+=x.shape[0]
            for j,(ln,qkv,o,qc,_,oc,ff1,ff2) in enumerate(self.layers):
                q,k,v=mx.split(project(norm(x,ln[0]),qkv),3,-1)
                k,v=heads(k),heads(v)
                if i:
                    k=mx.concatenate([kv[j][0],k],2)
                    v=mx.concatenate([kv[j][1],v],2)
                kv[j]=(k,v)
                x=x+project(attend(q,k,v,None if i else "causal"),o)
                x=x+project(attend(project(norm(x,ln[1]),qc),*cross[j]),oc)
                x=x+project(gelu(project(norm(x,ln[2]),ff1)),ff2)
            logits=project(norm(x[-1:],self.ln),self.head).reshape(9,1088)[:,:1025].astype(mx.float32)
            logits=mx.where((books[:,None]>0)&(mx.arange(1025)==1024),-1e9,logits)
            cutoff=mx.min(mx.topk(logits,50,axis=-1),axis=-1,keepdims=True)
            rng,key=mx.random.split(rng)
            tokens=mx.random.categorical(mx.where(logits>=cutoff,logits,-1e9),key=key)
            if i<8:
                tokens=mx.where(books>i,1025,tokens)
            result.append(tokens)
            mx.async_eval(tokens)
            if i%16==15:
                seq=np.array(mx.stack(result))
                stop=np.flatnonzero(seq[:,0]==1024)
                if len(stop) and stop[0]+8<=len(seq):
                    n=stop[0]
                    if n<20:raise ValueError("Short speech")
                    return np.stack([seq[j:j+n,j] for j in range(9)])[None].astype(np.int64)
        raise ValueError("Speech did not finish")

class Vocoder:
    """Run pinned DAC convolution graph in channels-last format on Metal."""
    def __init__(self, folder):
        g=onnx.load(str(folder/"dac.onnx")).graph
        self.layers=[]
        self.weights={}
        for t in g.initializer:
            a=onnx.numpy_helper.to_array(t)
            if len(a.shape)==3:
                a=a.transpose(0,2,1) if 'conv_t1.weight' not in t.name else a.transpose(1,2,0)
            if a.dtype==np.float32:
                a=a.astype(np.float16)
            self.weights[t.name]=mx.array(a)
        for n in g.node:
            attrs={a.name:onnx.helper.get_attribute_value(a) for a in n.attribute}
            self.layers.append((n.op_type,n.output[0],list(n.input),attrs))
        mx.eval(*self.weights.values())

    def decode(self,codes):
        d=dict(self.weights)
        d['audio_codes']=mx.array(codes.astype(np.int32))
        uses=Counter(k for _,_,keys,_ in self.layers for k in keys)
        for op,out,keys,a in self.layers:
            args=[d[k] for k in keys]
            x=args[0]
            if op=='Gather':
                y=mx.take(x,args[1].astype(mx.int32),axis=a.get('axis',0))
            elif op=='Transpose':
                y=x
            elif op=='Mul':
                y=x*args[1]
            elif op=='Pow':
                y=x*x
            elif op=='Sin':
                y=mx.sin(x)
            elif op=='Add':
                y=x+args[1]
            elif op=='Tanh':
                y=mx.tanh(x)
            elif op in ('Conv','ConvTranspose'):
                stride=a['strides'][0]
                pad=a['pads'][0]
                if op=='Conv':
                    y=mx.conv1d(x,args[1],stride=stride,padding=pad,dilation=a['dilations'][0])
                else:
                    # Two non-overlapping taps per phase for a kernel twice the stride.
                    w=args[1]
                    assert w.shape[1]==2*stride and 2*pad==stride
                    z=(x@w.transpose(2,1,0).reshape(w.shape[2],-1)).reshape(1,x.shape[1],2,stride,w.shape[0])
                    left,right=z[:,:,0],z[:,:,1]
                    zeros=mx.zeros_like(left[:,:1])
                    y=(mx.concatenate([left,zeros],1)+mx.concatenate([zeros,right],1)).reshape(1,-1,w.shape[0])[:,pad:-pad]
                if len(args)>2:
                    y=y+args[2]
            else:
                raise ValueError("Unexpected vocoder operator")
            for key in keys:
                uses[key]-=1
                if not uses[key]:
                    d.pop(key,None)
            if op=="ConvTranspose" or (op=="Conv" and "res_unit" in keys[1] and "conv2" in keys[1]):
                mx.eval(y)
            d[out]=y
        return np.array(y.reshape(-1).astype(mx.float32))
