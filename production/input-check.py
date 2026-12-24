"""Opt-in two-second local input check. Run from studio. No uploads or retained recordings."""
import argparse,os,tempfile,time,threading,functools,http.server,subprocess,json,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser()
parser.add_argument('--microphone',action='store_true',help='Use the Windows default microphone instead of the practice WAV')
args=parser.parse_args()
rt=Path(os.environ.get('HARBOR_TEST_RUNTIME') or Path(os.environ['LOCALAPPDATA'])/'Harbor Studio/runtime')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
with tempfile.TemporaryDirectory(prefix='HarborInput-') as folder,http.server.ThreadingHTTPServer(('127.0.0.1',5180),functools.partial(Quiet,directory='apps/editor/dist')) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    env=dict(os.environ,HARBOR_HOME=folder,ELEVENLABS_API_KEY='',OPENAI_API_KEY='')
    host=subprocess.Popen([rt/'node.exe',rt/'host.mjs',str(os.getpid())],env=env)
    try:
        session=Path(folder)/'session.json'
        for _ in range(200):
            if session.exists():break
            time.sleep(.05)
        config=json.loads(session.read_text())
        assert config['pid']==host.pid
        def read(op,**params):
            req=urllib.request.Request('http://127.0.0.1:'+str(config['port'])+'/api',json.dumps(dict(op=op,**params)).encode(),headers={'Authorization':'Bearer '+config['token'],'Content-Type':'application/json'})
            result=json.loads(urllib.request.urlopen(req).read())
            assert result['ok'],result.get('code')
            return result
        with sync_playwright() as w:
            flags=[] if args.microphone else ['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+str(rt/'sample/line.wav')]
            browser=w.chromium.launch(channel='msedge',headless=True,args=flags)
            context=browser.new_context(permissions=['microphone'])
            page=context.new_page()
            page.set_default_timeout(7500)
            page.add_init_script('sessionStorage.harbor='+json.dumps(session.read_text()))
            def click(name):
                page.locator('[data-do="'+name+'"]:visible').first.click()
                page.wait_for_timeout(320)
            page.goto('http://127.0.0.1:5180')
            click('pilot');click('shot:1');click('record')
            page.click('#enable')
            try:
                page.wait_for_selector('#hold:enabled')
                names=page.locator('#device option').all_text_contents()
                if args.microphone:print('Device list contains ATR2100x:',any('ATR2100x' in n for n in names))
                page.locator('#hold').focus()
                page.keyboard.down('Space')
                page.wait_for_timeout(1850)
                page.keyboard.up('Space')
                page.wait_for_selector('.dialogue-work',state='hidden')
            except Exception:
                print('Recorder status',page.inner_text('#voice-status'))
                raise
            click('save');click('file');click('home');click('open:0')
            page.wait_for_selector('#stage')
            project=read('get',projectId=read('list')['projects'][0]['id'])['project']
            cue=next(c for c in project['audio'] if c['bus']=='dialogue')
            assert cue['origin']=='recording' and cue['src'].startswith('data:audio/') and len(cue['takes'])>0
            print('Reopened',cue['duration'],'frames, peak',round(max(cue['waveform']),6),'mouth keys',len(cue['mouth']),'alternative takes',len(cue['takes']))
            assert 30<cue['duration']<64 and max(cue['waveform'])>0
            browser.close()
    finally:
        server.shutdown();host.terminate();host.wait(timeout=6)

