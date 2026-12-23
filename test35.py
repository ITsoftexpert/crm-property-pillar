from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch,Mock
from io import BytesIO
import json
import subprocess
import stage35
import zoho35

with TemporaryDirectory() as tmp:
    base=Path(tmp)/'stage'
    domain='staging.example.test'
    for bad in ('0.0.0.0/0','::','127.0.0.1','10.0.0.1'):
        try:
            stage35.prepare(base,domain,bad)
        except ValueError:
            continue
        raise AssertionError('Invalid public IP accepted')
    stage35.prepare(base,domain,'8.8.8.8')
    assert base.stat().st_mode & 0o777 == 0o700
    assert all(f.stat().st_mode & 0o777 == 0o400 for f in base.iterdir())
    assert json.loads((base/'postgres.json').read_text())['password']==(base/'dbapp').read_text()
    try:
        stage35.prepare(base,domain,'8.8.8.8')
    except FileExistsError:
        pass
    else:
        raise AssertionError('Keys would be overwritten')
    path=base/'vendors.json'
    def grant(expected):
        opener=Mock()
        opener.open.side_effect=[BytesIO(b'{"access_token":"demo","refresh_token":"example"}'),
                                 BytesIO(b'{"organizations":[{"organization_id":"123"}]}')]
        with patch('getpass.getpass',side_effect=['id','secret','code']):
            zoho35.connect(path,'1','in',expected,opener)
    old=path.read_bytes()
    try:
        grant('456')
    except ValueError:
        assert old==path.read_bytes()
    else:
        raise AssertionError('Wrong organisation')
    grant('123')
    assert json.loads(path.read_text())['workspaces']['1']['zoho']['post'] is False
    subprocess.run(['node','--input-type=module','-e',"""
        import {preflight} from './preflight32.js'
        import {writeFileSync} from 'node:fs'
        const root=process.argv[1]+'/'
        const env={CRM_ENV:'staging',CRM_ORIGIN:'https://stage.example.test',CRM_EMAIL_FILE:root+'email.json',CRM_BACKUP_KEY_FILE:root+'backup.key',CRM_BILLING_FILE:root+'billing.json',CRM_VENDORS_FILE:root+'vendors.json'}
        try{preflight(env,root);throw Error('Missing email accepted')}catch(e){if(!e.message.includes('CRM_EMAIL_FILE'))throw e}
        env.CRM_EMAIL_FILE=root+'mail-test.json'
        writeFileSync(env.CRM_EMAIL_FILE,JSON.stringify({key:'test',from:'otp@example.test'}))
        preflight(env,root)
    """,str(base)],check=True)
    print("PASS staging files, key preservation, address restrictions, mocked Zoho grant, email and CRM preflight")
