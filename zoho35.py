"""Store a Zoho Self Client grant in the dedicated staging configuration."""
import getpass
import json
import os
from pathlib import Path
import sys
import tempfile
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def connect(path, workspace, region, org, opener):
    if region not in ("in", "com", "eu") or not all(
        s.isascii() and s.isdigit() and int(s) > 0 for s in (workspace, org)
    ):
        raise ValueError("Invalid identifiers")
    content = json.loads(path.read_text())
    row = content.setdefault("workspaces", {}).setdefault(workspace, {})
    if "zoho" in row:
        raise ValueError("Existing connection")
    client, secret, code = [getpass.getpass(p + " (hidden) ").strip() for p in
                            ("Client ID", "Client secret", "One-time grant code")]
    if not all((client, secret, code)):
        raise ValueError("Incomplete input")
    data = urllib.parse.urlencode(dict(client_id=client, client_secret=secret,
        code=code, grant_type="authorization_code")).encode()
    with opener.open("https://accounts.zoho."+region+"/oauth/v2/token",data,timeout=15) as r:
        grant = json.load(r)
    if not grant.get("refresh_token") or not grant.get("access_token"):
        raise ValueError("Grant failed")
    req=urllib.request.Request("https://www.zohoapis."+region+"/books/v3/organizations",
        headers={"Authorization":"Zoho-oauthtoken "+grant["access_token"]})
    with opener.open(req,timeout=15) as r:
        if not any(str(x["organization_id"])==org for x in json.load(r)["organizations"]):
            raise ValueError("Organisation mismatch")
    row["zoho"]=dict(region=region,organization=org,post=False,deals={},clientId=client,
                     clientSecret=secret,refreshToken=grant["refresh_token"])
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False,mode="w") as out:
        json.dump(content,out,indent=2)
    try:
        os.chmod(out.name,0o400)
        if os.geteuid()==0:
            os.chown(out.name,1000,1000)
        os.replace(out.name,path)
    finally:
        Path(out.name).unlink(missing_ok=True)


if __name__=="__main__":
    if len(sys.argv)!=4 or os.geteuid()!=0 or not sys.stdin.isatty():
        sys.exit("sudo python3 zoho35.py WORKSPACE_ID in TEST_ORG_ID")
    try:
        connect(Path("/etc/pillar-stage35/vendors.json"),*sys.argv[1:],
                urllib.request.build_opener(NoRedirect()))
    except Exception:
        sys.exit("Check the private config, existing connection, region, org, read scope and fresh grant. No credentials displayed.")
    print("Staging organisation confirmed. Posting remains disabled. Recreate CRM with stage35.sh up.")
