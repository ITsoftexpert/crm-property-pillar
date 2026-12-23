# Phase 35 · Pillar cloud staging aur sandbox onboarding

**Status — deployable files ready. Server aur vendor accounts abhi connected nahi hain.** Yeh fresh staging host ke liye hai. Existing production website par scripts mat chalayein. Is setup ke saath cloud33.sh use na karein.

## 1 · Cloud aur domain

1. Apne company account par MFA on karein. Ek option [AWS Lightsail](https://aws.amazon.com/lightsail/pricing/) hai. Mumbai mein Linux IPv4 bundle, Ubuntu 24.04 LTS x86-64, 2 vCPU, 4 GB RAM, 80 GB SSD se small staging start kar sakte hain. Listed base $24/month hai. Purchase se pehle regional checkout, tax, snapshot aur traffic charges dekhein. Existing dedicated Ubuntu host bhi use ho sakta hai.
2. SSH key select karein. Private key apne Mac par rakhein. Static public IPv4 attach karein. Provider firewall mein TCP 22 sirf admin IP ko, TCP 80 aur 443 public ko allow karein. Database, Tally aur app ports ko public na kholein. Is setup mein direct DNS use karein, CDN proxy ya load balancer ke peeche IP rule alag configure karna padega.
3. DNS manager mein sirf naya A record banayein. Example host staging-crm, value server ka static IPv4. Main website, www aur mail records ko edit na karein. Neeche staging-crm.thepropertypillar.com example hai. Agar yeh naam pehle se use mein hai toh doosra unused subdomain lein. Tester public IP aapke browser ka internet IP hai, server ka address nahi.
4. Ubuntu server par [Docker Engine aur Compose plugin](https://docs.docker.com/engine/install/ubuntu/), Python 3, curl aur unzip install karein. Docker system service running honi chahiye. Rootful Docker aur official image user IDs assume kiye hain. Pehle SSH fingerprint provider console se match karein.
5. Mac par release ZIP wale folder se chalayein. SSH alias ko apne approved host se replace karein.

```sh
scp Pillar-Phase39.zip YOUR_SSH_ALIAS:~/
ssh YOUR_SSH_ALIAS
docker compose version
sudo docker info >/dev/null
mkdir -m 700 ~/pillar-stage35
unzip -q ~/Pillar-Phase39.zip -d ~/pillar-stage35
cd ~/pillar-stage35
sudo python3 stage35.py staging-crm.thepropertypillar.com YOUR_TESTER_PUBLIC_IP
```

Generator fresh /etc/pillar-stage35 folder, database passwords, MFA aur backup keys ek baar banata hai. Dobara run karne par purani keys overwrite nahi hongi. Keys ka offline encrypted backup rakhein. Editor se update karte waqt JSON syntax valid rakhein. Secrets chat, screenshots, Git ya shell commands mein mat daalein.

## 2 · OTP aur first launch

1. [Resend](https://resend.com/features/email-api) par dedicated sending subdomain verify karein. Test sender ke liye restricted sending key banayein. Sirf controlled test mailbox use karein. Hosted OTP real email bhejta hai.
2. Server par sudoedit /etc/pillar-stage35/email.json se key aur from fields fill karein. Example from value Pillar Staging <otp@YOUR_VERIFIED_DOMAIN> hai. Agar sudoedit read-only file reject kare toh trusted server editor ko sudo se use karein. File permissions stage35.sh check reset karta hai.
3. Pehli baar release folder mein commands ek-ek karke chalayein. Error aaye toh aage mat badhein.

```sh
sudo sh stage35.sh check
sudo sh stage35.sh init-empty
sudo sh stage35.sh up
sudo sh stage35.sh status
```

Check images build aur Caddy / CRM config validate karta hai. init-empty sirf naye empty staging database ke liye hai. Database local Docker volume mein hai aur Unix socket se connect hota hai. up CRM aur proxy recreate karta hai. Secrets edit karne ke baad up dobara chalayein. Volumes delete na karein. Cloud machine fail hone par same-host backup bhi ja sakta hai. Off-host encrypted copy ka restore alag test karein.

4. HTTPS /readyz par ready verify karein. Tester IP se CRM open karein, yellow STAGING banner dekhein. Doosre network se login page 403 aana chahiye. IP badle toh /etc/pillar-stage35/host.json mein client edit karke up chalayein. Public callback routes IP gate se exempt hain.
5. Test user Register karein, OTP verify karein, Growth trial aur owner MFA enable karein. Workspace ka numeric ID note karein. Neeche 1 ko actual ID se replace karein. Pehle ek hi vendor configure karna theek hai. Missing provider ko JSON se omit karein.

## 3 · WhatsApp Cloud API

1. [Meta Developers](https://developers.facebook.com/apps/) mein business app banayein. WhatsApp product/use case add karein. API Setup mein test sender select karein. Apna test recipient add aur verify karein. [Meta Cloud API collection](https://www.postman.com/meta/whatsapp-business-platform/collection/wlk6lh4/whatsapp-cloud-api) dekhein.
2. Phone Number ID, WABA ID, temporary access token, current supported Graph version aur App Settings se app secret lein. Phone Number ID aur mobile number alag hote hain. Ek random verify token password manager mein generate karein. WABA ID reference ke liye rakhein.
3. /etc/pillar-stage35/channels.json mein neeche ka structure use karein. vNN.N ko app ke actual version se replace karein. Save karke sudo sh stage35.sh up chalayein.

```json
{"1":{"waNumber":"PHONE_NUMBER_ID","waToken":"TEMP_TOKEN","version":"vNN.N","live":false,"inbox":{"secret":"APP_SECRET","verify":"YOUR_VERIFY_TOKEN","send":false}}}
```

4. Meta WhatsApp Configuration mein callback https://staging-crm.thepropertypillar.com/whatsapp/1 aur same verify token set karein. Verify and save, messages field subscribe karein aur test WABA app se subscribed hona confirm karein. [Webhook setup](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/).
5. Apne verified phone se test sender par enquiry bhejein. Sahi workspace inbox mein ek message milna chahiye. Token expire ho toh replace karke up chalayein. Outbound CRM replies disabled hain. Manual number mapping aur Embedded Signup ek hi workspace par combine na karein. Embedded Signup ka separate app flow [Phase 33](PHASE33.md) mein hai.

## 4 · Razorpay aur Stripe

1. [Razorpay Dashboard](https://dashboard.razorpay.com/) mein Test Mode select karein. Account & Settings → API Keys mein test key pair generate karein. Account ID note karein. [Webhooks](https://razorpay.com/docs/webhooks/setup-edit-payments/) mein https://staging-crm.thepropertypillar.com/billing/razorpay add karein. Webhook secret API secret se alag banayein. Payment Links aur subscriptions ki availability dashboard mein check karein.
2. Razorpay events — payment_link.paid, payment_link.expired, refund.processed, subscription.charged, subscription.pending, subscription.halted, subscription.cancelled, subscription.completed, subscription.expired. Sirf available events select karein. Missing event ko launch checklist par open rakhein.
3. [Stripe](https://dashboard.stripe.com/) mein sandbox select karein. [API keys](https://docs.stripe.com/keys) se test secret key lein. [Workbench → Webhooks](https://docs.stripe.com/webhooks) mein apne account ke liye event destination add karein. URL https://staging-crm.thepropertypillar.com/billing/stripe rakhein. Isi endpoint ka signing secret copy karein. [India onboarding](https://support.stripe.com/questions/stripe-accounts-are-invite-only-in-india) ke liye invite lag sakta hai.
4. Stripe events — checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired, invoice.payment_succeeded, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted, charge.refunded.
5. /etc/pillar-stage35/billing.json mein sirf available provider blocks rakhein. Placeholder ko actual sandbox value se replace karein.

```json
{
  "mode":"sandbox",
  "razorpay":{"id":"rzp_test_REPLACE","key":"TEST_KEY_SECRET","webhook":"RAZORPAY_WEBHOOK_SECRET","account":"acc_REPLACE"},
  "stripe":{"key":"sk_test_REPLACE","webhook":"whsec_REPLACE"}
}
```

6. up ke baad CRM Packages se test checkout create karein. Provider test details hi use karein. Har provider ke liye success, failure, duplicate event aur full refund test karein. Ek hi order par ek activation, invoice aur refund credit verify karein. Dashboard ka generic test event existing CRM order se linked nahi hota. Payment aur refund IDs ko test ledger se match karein.

## 5 · TallyPrime

1. [TallyPrime](https://help.tallysolutions.com/pre-requisites-for-integrations/) mein alag fictional company banayein. Test bank aur customer ledgers create karein. Pehle XML export/import se test karein. Is mode ke liye public URL ya API key ki zarurat nahi hai.
2. /etc/pillar-stage35/vendors.json mein example company, bank ledger aur deal ID to party mapping replace karein. First 1 workspace ID hai aur parties wala 1 ERP deal ID hai.

```json
{"workspaces":{"1":{"tally":{"company":"Pillar Test","accounts":{"Bank":"Demo Bank"},"parties":{"1":"Demo Buyer"},"post":false}}}}
```

3. CRM mein demo booking aur Bank receipt banayein. Integration Center se voucher XML download karke test company mein ek baar import karein. Bank aur party balance match karein. Refund bhi check karein.
4. Direct connection ke liye running TallyPrime ka local HTTP/XML server, aam taur par port 9000, aur separately provisioned authenticated private HTTPS bridge chahiye. Tally block mein url aur token add karein. Cloud container ka localhost office PC nahi hai. Public internet par 9000 expose na karein. Bridge ke bina company probe fail hoga, manual XML flow phir bhi kaam kar sakta hai. Direct posting staging mein disabled hai.

## 6 · Zoho Books

1. [Zoho Books Sandbox](https://www.zoho.com/books/help/settings/developer-and-data/sandbox.html) mein Settings → Developer & Data → Sandbox → New Sandbox dekhein. Go to Sandbox se test organisation kholein. Agar plan mein option available nahi hai toh separate test organisation use karein. Organisation ID aur region confirm karein. Production organisation select na karein.
2. [Zoho API Console India](https://api-console.zoho.in/) ya corresponding data centre mein Self Client banayein. Client ID aur secret securely save karein. Generate Code mein read-only ZohoBooks.settings.READ scope use karein. [Self Client flow](https://www.zoho.com/developer/oauth/self-client/authorization-code-flow.html) aur [organisation API](https://www.zoho.com/books/api/v3/organizations/) dekhein.
3. Server terminal pe command ready rakhein. 1 aur TEST_ORG_ID replace karein. Region in, com ya eu supported hai. Fresh code expiry se pehle enter karein.

```sh
sudo python3 zoho35.py 1 in TEST_ORG_ID
sudo sh stage35.sh up
sudo sh stage35.sh verify 1
```

4. Hidden prompts mein Client ID, Client Secret aur one-time grant code daalein. Helper refresh token store karne se pehle organisation access verify karta hai. Existing Zoho entry overwrite nahi karta. Yeh ID accessibility check hai. Operator ko sandbox identity khud confirm karni hogi. Payment creation permission aur live posting disabled rakhein.

## 7 · Final evidence

Run sudo sh stage35.sh verify 1 with actual workspace ID. Stripe balance, Razorpay test payment list, WhatsApp number, Tally company aur Zoho organisation read checks hain. verified sirf connection evidence hai. missing/failed/mismatch par credentials, scope, region aur endpoint check karein. Koi provider unavailable hua toh command nonzero return karegi. Test evidence mein time, status aur redacted reference rakhein. Secrets, QR, OTP, customer contacts aur screenshots containing credentials share na karein. [Phase 34 acceptance gates](PHASE34.md) production ke liye abhi bhi applicable hain.
