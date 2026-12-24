"""Disposable Harbor test profile only. Run against localhost dist using HARBOR_HOME=%TEMP%/HarborUITest-22."""
from playwright.sync_api import sync_playwright
import json, os, pathlib, sys
out=pathlib.Path(os.getenv('TEMP'))/'HarborShotsV1'
out.mkdir(exist_ok=True)
with sync_playwright() as w:
 browser=w.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900})
 home=pathlib.Path(os.getenv('TEMP'))/os.getenv('HARBOR_UI_PROFILE','HarborUITest-22')
 assert home.parent == pathlib.Path(os.environ['TEMP']) and home.name.startswith(('HarborUITest-','HarborWorkspaceV1-'))
 page.add_init_script('sessionStorage.harbor='+json.dumps((home/'session.json').read_text()))
 page.set_default_timeout(6500)
 errors=[]
 page.on('pageerror',lambda e:errors.append(e.stack or str(e)))
 page.on('dialog',lambda d:d.accept())
 def snap(name):
  page.wait_for_timeout(240)
  page.screenshot(path=out/(name+'.png'))
 def click(name):
  page.locator('[data-do="'+name+'"]:visible').first.click()
  page.wait_for_timeout(250)
 try:
  page.goto('http://127.0.0.1:5180')
  page.wait_for_selector('.lead')
  snap('start')
  click('course')
  page.fill('#searchlesson','VEGAS')
  assert page.locator('[data-lesson]:visible').count()==1
  click('close')
  click('pilot')
  page.wait_for_selector('#stage')
  snap('pilot')
  click('shot:1')
  snap('line')
  click('play')
  page.wait_for_timeout(1030)
  click('play')
  snap('talk')
  current=page.locator('#local').inner_text()
  click('record')
  page.wait_for_selector('.dialogue-work')
  snap('record')
  click('close')
  assert page.locator('#local').inner_text()==current
  click('shot:0')
  page.select_option('#expression','happy')
  page.wait_for_timeout(500)
  click('undo');click('redo');click('save')
  assert page.locator('#expression').input_value()=='happy'
  click('dock:Library');snap('library');click('dock:Shots')
  click('review');snap('review');click('close')
  click('export');click('render:review');snap('jobs');click('close')
  page.set_viewport_size({'width':900,'height':600})
  snap('small')
  for target in ('key','add'):
   assert page.locator('[data-do="'+target+'"]').first.evaluate('(e)=>e.getBoundingClientRect().bottom < document.querySelector(".timeline").getBoundingClientRect().top')
  click('camera');click('next');snap('camera')
  assert page.locator('[data-do=key]').count()==0
  click('setcam')
  assert page.locator('[data-do="seek:camera:1"]').count()==1
  assert page.locator('[data-do="seek:0:1"]').count()==0
  click('undo');click('first');click('panel:Direct')
  click('timefit:shot')
  width=page.locator('.ruler .rail').bounding_box()['width']
  click('zoom:in')
  assert page.locator('.ruler .rail').bounding_box()['width']>1.95*width
  click('foldaudio');snap('zoom');click('foldaudio');click('timefit:episode')
  click('sheet');snap('sheet');click('close')
  click('draw');snap('draw');click('close')
  click('record');snap('record-small');click('close')
  click('file');click('home');click('open:0')
  assert page.locator('#expression').input_value()=='happy'
  page.set_viewport_size({'width':1230,'height':790})
  click('timingtools');click('compare');page.wait_for_selector('#ab canvas');snap('compare');click('close')
  click('mix');page.check('#solo0');click('applymix');assert 'Solo' in page.locator('[data-do=mix]').inner_text()
  click('mix');page.uncheck('#solo0');click('applymix')
  click('mix');click('event:1');click('replaceaudio:1')
  page.fill('#soundPath', str((pathlib.Path('production/sample/sfx.wav')).resolve()))
  click('frompath');page.wait_for_timeout(350)
  assert 'sfx.wav' in page.locator('.sfx').first.inner_text()
  click('undo')
  click('clip:0:0');page.wait_for_selector('#putclip');snap('action');page.click('#putclip');page.wait_for_timeout(500)
  click('panel:Shot');page.fill('#duration','80');page.select_option('#mode','Fixed cut');click('setshot');click('trimconfirm')
  assert page.locator('button.shot').count()==4
  click('undo')
  assert page.locator('button.shot').count()==3
  click('panel:Direct')
  click('publish');page.fill('#assetname','Practice copy');click('post');page.wait_for_timeout(400)
  click('catalog');snap('catalog');click('close')
  click('file');click('maketemplate');click('post');page.wait_for_timeout(400)
  click('catalog');page.locator('[data-do^="template:"]').first.click()
  page.wait_for_selector('#stage')
  page.wait_for_timeout(500)
  assert page.locator('.music').count()==0
  click('file');click('home');click('lesson')
  page.wait_for_selector('#stage');click('panel:Shot');page.select_option('#bg','pier');click('setshot')
  click('dock:Library');click('asset:0')
  canvas=page.locator('#stage').bounding_box()
  page.mouse.move(canvas['x']+canvas['width']*.5,canvas['y']+canvas['height']*.55)
  page.mouse.down()
  page.mouse.move(canvas['x']+canvas['width']*.67,canvas['y']+canvas['height']*.55,steps=7)
  page.mouse.up();page.wait_for_timeout(450)
  assert float(page.input_value('#x'))>1100
  click('undo');assert float(page.input_value('#x'))==960
  click('redo');click('save')
  click('dock:Library');click('ai');snap('artwork');click('close')
  click('import')
  page.set_input_files('#v0',str(pathlib.Path('apps/desktop/harbor.png').resolve()))
  page.wait_for_timeout(280);click('addart');page.wait_for_timeout(250)
  assert page.locator('#arm').count()==0
  assert page.locator('[data-do=cutout]').count()==1
  click('action');page.wait_for_selector('#putclip');snap('imported-actions');click('close')
  click('publish');click('post');page.wait_for_timeout(400)
  click('publish');page.select_option('#version','New revision');click('post');page.wait_for_timeout(400)
  click('undo');click('catalog');page.locator('[data-do^="adopt:"]').last.click();page.wait_for_timeout(500)
  assert page.locator('[data-do=applyrevision]').is_enabled()
  assert all(page.locator('article canvas').evaluate_all("xs=>xs.map(x=>x.getContext('2d').getImageData(0,0,x.width,x.height).data.some(c=>c>0))"))
  snap('revision');click('close')
  click('rig');page.wait_for_selector('.rig-cycle',timeout=12000);snap('rig')
  page.get_by_text('← Back to Studio').first.click();page.wait_for_selector('#stage',timeout=12000)
  assert not errors
  print('UI tests passed')
 except Exception as e:
  snap('error')
  print(str(e)[:450],errors, page.locator('body').inner_text()[-590:].encode('ascii','replace'))
  raise
