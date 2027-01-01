# Run: python test/test.py  (needs: pip install playwright)
from playwright.sync_api import sync_playwright
import pathlib, io, zipfile, json, subprocess, http.server, functools, threading
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
root=pathlib.Path(__file__).resolve().parent.parent
subprocess.run(['python3',str(root/'test'/'sample.py')],check=True,cwd=root)
with sync_playwright() as p:
    b=p.chromium.launch(); errors=[]
    g=b.new_page(viewport={'width':1200,'height':750})
    g.on('pageerror',lambda e:errors.append(str(e))); g.on('dialog',lambda d:errors.append('dialog'))
    g.goto((root/'release'/'Chat Shelf.html').as_uri())
    g.set_input_files('#file',str(root/'test'/'sample.zip'))
    g.get_by_text('Imported 3 chats and 2 projects').wait_for()
    g.locator('#nav').get_by_text('Offline reader idea').click()
    assert g.locator('.msg').count()==2 and g.locator('pre .copy').count()==1 and g.locator('#view img').count()==0
    g.screenshot(path=str(root/'release'/'desktop.png'))
    g.fill('#search','آزمائش'); assert g.locator('#nav .row').count()==1
    g.fill('#search','')
    g.locator('#nav').get_by_text('▤ Application').click(); assert g.get_by_text('Chats (1)').is_visible()
    g.locator('#nav').get_by_text('▤ Learning').click(); assert g.locator('#view').get_by_text('Guessed chat').is_visible()
    g.get_by_text('Add chats to this project').click(); g.locator('.pick',has_text='اردو').locator('input').check(); g.get_by_text('Add selected').click()
    g.get_by_text('Chats (2)').wait_for()
    g.reload(); g.locator('#nav').get_by_text('Offline reader idea').wait_for()
    g.set_viewport_size({'width':390,'height':780}); g.click('#menu'); g.locator('#nav').get_by_text('Offline reader idea').click()
    g.wait_for_timeout(300); g.screenshot(path=str(root/'release'/'mobile.png'))
    # phone sync: fake the native platform, fetch from the real one-time server, save into a fresh database
    g.set_viewport_size({'width':1200,'height':750})
    g.set_input_files('#file',str(root/'test'/'sample2.zip'))
    g.get_by_text('from second@example.com').wait_for()
    nav=g.locator('#nav')
    assert nav.get_by_text('Second account chat').count()==1 and nav.get_by_text('Offline reader idea').count()==0
    assert nav.get_by_text('▤ Application').count()==0
    g.select_option('#account','u1')
    assert nav.get_by_text('Offline reader idea').count()==1 and nav.get_by_text('Second account chat').count()==0
    g.click('#rename'); g.fill('#view input','Personal'); g.click('#view .primary')
    g.locator('#account option',has_text='Personal').wait_for(state='attached')
    g.set_input_files('#file',str(root/'test'/'sample.zip')); g.get_by_text('from Personal').wait_for()
    g.set_input_files('#file',[str(root/'test'/'sample.zip'),str(root/'test'/'sample2.zip')]); g.get_by_text('from 2 accounts').wait_for()
    assert g.evaluate('chats.length')==4 and g.evaluate('accounts.length')==2
    g.screenshot(path=str(root/'release'/'accounts.png'))
    (root/'release'/'manifest.json').write_text(json.dumps({'files':[{'url':'https://example.com/a.zip'}]}))
    g.set_input_files('#file',str(root/'release'/'manifest.json')); g.get_by_text('Download file 1').wait_for()
    (root/'release'/'other.json').write_text(json.dumps({'foo':'secret text'}))
    g.set_input_files('#file',str(root/'release'/'other.json')); g.get_by_text('other.json: foo').wait_for()
    assert g.get_by_text('secret text').count()==0
    data=io.BytesIO()
    with zipfile.ZipFile(data,'w') as z: z.writestr('data.json',json.dumps({'chats':g.evaluate('chats'),'projects':g.evaluate('projects'),'accounts':g.evaluate('accounts')}))
    srv=subprocess.Popen(['node',str(root/'test'/'sync_server.js')],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
    srv.stdin.write(data.getvalue()); srv.stdin.close(); link=srv.stdout.readline().decode().strip()
    web=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
    threading.Thread(target=web.serve_forever,daemon=True).start()
    ph=p.chromium.launch(args=['--disable-web-security','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    m=ph.new_page(viewport={'width':390,'height':780}); m.on('pageerror',lambda e:errors.append(str(e)))
    m.add_init_script('window.Capacitor={isNativePlatform:()=>true}')
    m.goto(f'http://127.0.0.1:{web.server_port}/index.html')
    m.click('#menu'); m.click('#syncBtn'); m.fill('.center input',link); m.get_by_text('Use link').click()
    m.get_by_text('Synced 4 chats and 3 projects from 2 account(s)').wait_for()
    m.reload(); assert m.evaluate('chats.length')==4 and m.evaluate('accounts.length')==2
    assert srv.stdout.readline().strip()==b'sent'; srv.wait(5)
    web.shutdown(); ph.close()
    assert not errors, errors
    print('PASS'); b.close()
