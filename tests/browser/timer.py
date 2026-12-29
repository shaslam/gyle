# Browser test for the timer that follows a Gyle account: a web browser (with two tabs) and the
# Android app's page (a fake `GyleNative` object) are signed in to one simulated account.
# Needs: Python Playwright, Google Chrome at /usr/bin/google-chrome, and the app served on port 8765:
#   python3 -m http.server 8765   (from the repo root, in another terminal)
#   python3 tests/browser/timer.py
# Unlike the other browser tests, this one stops at the first check that fails.
import json, time, urllib.parse, pathlib
from playwright.sync_api import sync_playwright
SB='https://mock.supabase.co'; U='http://localhost:8765/'
ROOT=pathlib.Path(__file__).resolve().parents[2]
rows={('recipes','house-pale-ale'): {'data': json.loads((ROOT/'recipes'/'house-pale-ale.json').read_text()), 'updated_at': 'v0'}}
n=[0]; writes=[]; offline=set(); live={'rt0'}; refreshes=[]
CORS={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
def J(route, status, body): route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
def service(who):
    def sb(route):
        r=route.request; u=urllib.parse.urlparse(r.url); q=urllib.parse.parse_qs(u.query)
        if r.method=='OPTIONS': return route.fulfill(status=204, headers=CORS)
        if who in offline: return route.abort()
        if u.path=='/auth/v1/settings': return J(route,200,{'external':{}})
        if u.path=='/auth/v1/token': # a refresh token works once
            old=json.loads(r.post_data)['refresh_token']; refreshes.append(old)
            if old not in live: return J(route,400,{'msg':'Invalid Refresh Token'})
            live.remove(old); n[0]+=1; live.add(f'rt{n[0]}')
            return J(route,200,{'access_token':f'at{n[0]}','refresh_token':f'rt{n[0]}','expires_in':3600,'user':{'id':'u1','email':'a@b.c'}})
        if u.path!='/rest/v1/documents': return J(route,404,{'message':'not found'})
        if r.method=='POST':
            b=json.loads(r.post_data); n[0]+=1; rows[(b['kind'],b['id'])]={'data':b['data'],'updated_at':f'v{n[0]}'}; writes.append((who,b['kind'],b['id']))
            return J(route,201,[{'updated_at':f'v{n[0]}'}])
        kind=q['kind'][0][3:]; did=q.get('id',[''])[0][3:]
        out=[{'id':k[1],**v} for k,v in rows.items() if k[0]==kind and (not did or k[1]==did)]
        J(route,200,[{f:o[f] for f in q['select'][0].split(',')} for o in out])
    return sb
def signed_in(expires, rt): return "location.protocol === 'http:' && (localStorage.getItem('gyle.supabase.v1') || (localStorage.setItem('gyle.storage.v1', '{\"mode\":\"supabase\",\"owner\":\"supabase:u1\"}'), localStorage.setItem('gyle.supabase.v1', JSON.stringify({session:{access_token:'at0',refresh_token:'%s',expires_at:Date.now()+%d,user:{id:'u1',email:'a@b.c'}}}))));" % (rt, expires)
FAKE="""
window.__calls = [];
window.GyleNative = Object.fromEntries(['saveFile','print','setAlarms','showAlert','notifyStatus','askToNotify','keepAwake','openExternal'].map(name =>
  [name, (...args) => { window.__calls.push([name, ...args]); return name === 'notifyStatus' ? 'granted' : name === 'saveFile' ? '' : undefined; }]));
"""
errs=[]
def context(b, who, extra='', expires=3600000, rt='rt0'):
    c=b.new_context(viewport={'width':390,'height':844}); c.set_default_timeout(5000)
    c.add_init_script(signed_in(expires, rt)+extra)
    c.route('**/js/config.js', lambda route: route.fulfill(status=200, content_type='text/javascript', body=f"export const SUPABASE_URL = '{SB}';\nexport const SUPABASE_KEY = 'PUBKEY';\n"))
    c.route(SB+'/**', service(who)); c.on('weberror', lambda e: errs.append(f'{who}: {e.error}'))
    return c
T="JSON.parse(localStorage.getItem('gyle.timer.v1'))"
def ok(what, cond):
    print('ok  ' if cond else 'FAIL', what, flush=True)
    if not cond: raise SystemExit(1)
def see(pg, what, js, limit=17):
    t=time.time()
    while not pg.evaluate(f'(() => {{ try {{ return !!({js}); }} catch {{ return false; }} }})()'): # the page's CSP forbids wait_for_function
        if time.time()-t>limit: print('timer here:', pg.evaluate(T)); ok(what, False)
        pg.wait_for_timeout(100)
    ok(f'{what} ({time.time()-t:.1f} s)', True)
def seg(pg, name): pg.locator('#timer-card [data-act=t-seg]', has_text=name).first.click()
def alarms(pg): return json.loads([c for c in pg.evaluate('window.__calls') if c[0]=='setAlarms'][-1][1])

with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    cw=context(b,'web'); ca=context(b,'app',FAKE)
    app=ca.new_page(); app.goto(U+'#recipes')
    web=cw.new_page(); web.goto(U+'#recipe/house-pale-ale')
    web.click('[data-act=brew]'); web.wait_for_selector('#timer-card [data-act=t-start]')
    ok('a timer that nobody started is not sent', not [w for w in writes if w[2]=='timer'])

    # Web to app. The app has not seen this brew log yet.
    seg(web,'Boil'); web.click('[data-act=t-start]')
    see(app,'started on the web, runs in the app',"/Boil/.test(document.querySelector('#timer-chip').textContent) && document.querySelector('#timer-chip').className.includes('run')")
    ok('same end time', app.evaluate(T)['endsAt']==web.evaluate(T)['endsAt'])
    ok('the app sets its alarms', any('finished' in a['title'] for a in alarms(app)) and len(alarms(app))>1)
    see(app,'the brew log came along',"Object.keys(JSON.parse(localStorage.getItem('gyle.cache.v1')).brews).length === 1")
    ok('the timer is not among the settings documents', app.evaluate("!JSON.parse(localStorage.getItem('gyle.cache.v1')).settings.timer"))

    # App to web.
    app.click('#timer-chip'); app.click('[data-act=t-pause]')
    see(web,'paused in the app, paused on the web',f'{T}.endsAt === null')
    ok('no alarms while paused', alarms(app)==[])
    app.click('[data-act=t-adj][data-d="1"]')
    see(web,'a minute more',f'{T}.remaining === {app.evaluate(T)["remaining"]}')

    # No connection: the press waits, and goes out later.
    offline.add('app'); app.click('[data-act=t-start]'); app.wait_for_timeout(1000)
    ok('offline: the app counts, the web does not know', app.evaluate(T)['endsAt'] and not web.evaluate(T)['endsAt'])
    offline.clear(); see(web,'back online: the web runs',f'!!{T}.endsAt')

    # Two tabs of one browser.
    tab=cw.new_page(); tab.goto(U+'#recipes'); tab.click('#timer-chip'); tab.click('[data-act=t-pause]')
    see(web,'paused in the second tab, paused in the first',"document.querySelector('#timer-card [data-act=t-start]')")
    see(app,'and in the app',f'{T}.endsAt === null')
    # An end that comes near: both tabs say so, and the app too.
    sync=json.loads(json.dumps(rows[('settings','timer')]['data'])); now=web.evaluate('Date.now()')
    sync.update(endsAt=now+9000, at=now, done=False); n[0]+=1; rows[('settings','timer')]={'data':sync,'updated_at':f'v{n[0]}'}
    for pg,who in ((web,'first tab'),(tab,'second tab'),(app,'app')): see(pg,f'the end is announced: {who}',"/Boil finished/.test(document.querySelector('#toast').textContent)")
    ok('done everywhere', all(x.evaluate(T)['done'] for x in (web,tab,app)))

    # Sound after a reload: the first press on the page is enough.
    snd="window.__ctx = 0; { const A = window.AudioContext; window.AudioContext = class extends A { constructor() { super(); window.__ctx++; } }; }"
    web.add_init_script(snd); seg(web,'Boil'); web.click('[data-act=t-start]'); web.reload(); web.wait_for_selector('#timer-card [data-act=t-pause]')
    before=web.evaluate('window.__ctx'); web.click('#timer-card .t-read')
    ok('sound is ready after a reload and one press', before==0 and web.evaluate('window.__ctx')==1)

    # An old timer makes no noise on a device that finds it later.
    now=web.evaluate('Date.now()'); sync.update(endsAt=now-600000, at=now-900000, fired={}); n[0]+=1; rows[('settings','timer')]={'data':sync,'updated_at':f'v{n[0]}'}
    late=context(b,'late',FAKE).new_page(); late.goto(U+'#recipes')
    see(late,'a timer that ended 10 minutes ago shows as done',f'{T}?.done === true')
    ok('without an alert', not [c for c in late.evaluate('window.__calls') if c[0]=='showAlert'])

    # The sign-in is renewed one time for two tabs, although a refresh token works once.
    live.add('rtx'); refreshes.clear()
    c2=context(b,'tabs',expires=0,rt='rtx'); t1=c2.new_page(); t2=c2.new_page()
    t1.goto(U+'#recipes',wait_until='commit'); t2.goto(U+'#recipes')
    for t in (t1,t2): see(t,'signed in after the renewal',"JSON.parse(localStorage.getItem('gyle.cache.v1') || '{}').recipes && JSON.parse(localStorage.getItem('gyle.supabase.v1')).session?.expires_at > Date.now() + 60000")
    t1.wait_for_timeout(1500); ok('one renewal, still signed in', refreshes==['rtx'] and t1.evaluate("!!JSON.parse(localStorage.getItem('gyle.supabase.v1')).session"))
    ok(f'no page errors {errs}', not errs)
    b.close()
print('All checks passed.')
