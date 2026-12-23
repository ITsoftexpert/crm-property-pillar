"""Create a new private staging configuration once. No network access."""
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import sys

def prepare(root, domain, client):
    if not re.fullmatch(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", domain):
        raise ValueError("Use a staging DNS hostname without scheme or path")
    addr = ipaddress.ip_address(client)
    if not addr.is_global or addr.is_multicast or "%" in client:
        raise ValueError("Provide the tester's public IP, never a network range")
    root.mkdir(mode=0o700, exist_ok=False)
    def put(name, content, uid=1000):
        path = root / name
        with path.open("xb") as out:
            out.write(content if isinstance(content,bytes) else (json.dumps(content,indent=2)+"\n").encode())
        path.chmod(0o400)
        if os.geteuid()==0:
            os.chown(path,uid,uid)
    app = secrets.token_hex(32)
    put("dbroot", secrets.token_hex(32).encode(),999)
    put("dbapp", app.encode(),999)
    put("postgres.json",dict(host="/var/run/postgresql",port=5432,database="pillar_test",user="pillar_stage",password=app,schema="pillar_staging"))
    put("mfa.key", secrets.token_bytes(32))
    put("backup.key", secrets.token_bytes(32))
    put("channels.json",{})
    put("integrations.json",{})
    put("billing.json",dict(mode="sandbox"))
    put("vendors.json",dict(workspaces={}))
    put("google.json",None)
    put("email.json",dict(key="", **{"from":""}))
    put("host.json",dict(domain=domain,client=str(addr)),0)

if __name__=="__main__":
    if len(sys.argv)!=3 or os.geteuid()!=0:
        sys.exit("Run with sudo python3 stage35.py STAGING_HOST TESTER_PUBLIC_IP on a fresh Linux host")
    os.umask(0o077)
    prepare(Path("/etc/pillar-stage35"),*sys.argv[1:])
    print("Created private configuration. Fill email.json before startup.")

