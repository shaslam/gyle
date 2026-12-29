# Browser test for notes (Edit, Save, Cancel, drafts) and for the refractometer tool.
# Needs: Python Playwright, Google Chrome at /usr/bin/google-chrome, and the app served on port 8765:
#   python3 -m http.server 8765   (from the repo root, in another terminal)
#   python3 tests/browser/notes.py
# It stops at the first check that fails.
import json, sys, urllib.parse, pathlib
from playwright.sync_api import sync_playwright
SB='https://mock.supabase.co'; U='http://localhost:8765/'
ROOT=pathlib.Path(__file__).resolve().parents[2]
rows={('recipes','house-pale-ale'): {'data': json.loads((ROOT/'recipes'/'house-pale-ale.json').read_text()), 'updated_at': 'v0'}}
n=[0]
CORS={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
def J(route, status, body): route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
def sb(route):
    r=route.request; u=urllib.parse.urlparse(r.url); q=urllib.parse.parse_qs(u.query)
    if r.method=='OPTIONS': return route.fulfill(status=204, headers=CORS)
    if u.path!='/rest/v1/documents': return J(route,200,{})
    if r.method=='POST':
        b=json.loads(r.post_data); n[0]+=1; rows[(b['kind'],b['id'])]={'data':b['data'],'updated_at':f'v{n[0]}'}
        return J(route,201,[{'updated_at':f'v{n[0]}'}])
    did=q.get('id',[''])[0][3:]
    J(route,200,[{f:{'id':k[1],**v}[f] for f in q['select'][0].split(',')} for k,v in rows.items() if k[0]==q['kind'][0][3:] and (not did or k[1]==did)])
SIGNED="location.protocol === 'http:' && !localStorage.getItem('gyle.supabase.v1') && (localStorage.setItem('gyle.storage.v1', '{\"mode\":\"supabase\",\"owner\":\"supabase:u1\"}'), localStorage.setItem('gyle.supabase.v1', JSON.stringify({session:{access_token:'a',refresh_token:'r',expires_at:Date.now()+3600000,user:{id:'u1',email:'a@b.c'}}})));"
def ok(what, cond, more=''):
    print('ok  ' if cond else 'FAIL', what, '' if cond else more, flush=True)
    if not cond: sys.exit(1)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c=b.new_context(viewport={'width':390,'height':844}); c.set_default_timeout(5000); c.add_init_script(SIGNED)
    c.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body=f"export const SUPABASE_URL = '{SB}';\nexport const SUPABASE_KEY = 'PUBKEY';\n"))
    c.route(SB+'/**', sb)
    pg=c.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    stored=lambda kind: [v['data'] for k,v in rows.items() if k[0]==kind][0]
    local=lambda: list(pg.evaluate("JSON.parse(localStorage.getItem('gyle.cache.v1')).brews").values())[0]['data']
    wait=lambda ms=600: pg.wait_for_timeout(ms)
    pg.goto(U+'#recipe/house-pale-ale'); pg.click('[data-act=brew]'); pg.wait_for_selector('#sec-timeline')
    wait(3500) # the new brew log saves itself

    # A new timeline note.
    pg.click('[data-act=tl-note]'); ok('cursor in the new note', pg.evaluate("document.activeElement.id")=='nx-new')
    pg.click('[data-act=note-save]'); ok('an empty note is refused', 'Write something' in pg.inner_text('#toast') and pg.is_visible('#nx-new'))
    pg.fill('#nx-new','Mash smells good <b>'); wait(3000)
    ok('typing saves nothing', not local().get('timeline') and not stored('brews').get('timeline') and pg.inner_text('#ns-new')=='Not saved yet')
    pg.reload(); pg.wait_for_selector('#nx-new'); ok('the draft is there after a reload', pg.input_value('#nx-new')=='Mash smells good <b>')
    pg.click('[data-act=note-save]'); wait(); e=local()['timeline'][0]
    ok('Save puts it in the timeline', e['text']=='Mash smells good <b>' and e['t'] and pg.inner_text('.tl-entry .note-text')=='Mash smells good <b>' and not pg.locator('#nx-new').count())

    # Edit an entry, and its time. Cancel asks once when there is something to lose.
    pg.click(f'[data-act=note-edit][data-k="{e["id"]}"]'); pg.fill(f'#nx-{e["id"]}','Other text'); pg.click('[data-act=note-cancel]')
    ok('Cancel asks first', pg.locator('[data-act=note-cancel]').inner_text().lower()=='tap again to discard')
    pg.click('[data-act=note-cancel]'); ok('then the old text is back', pg.inner_text('.tl-entry .note-text')=='Mash smells good <b>')
    pg.click(f'[data-act=note-edit][data-k="{e["id"]}"]'); pg.fill(f'#nt-{e["id"]}','2026-01-02T10:30'); pg.click('[data-act=note-save]'); wait()
    ok('a new time is saved', local()['timeline'][0]['t']=='2026-01-02T10:30' and pg.inner_text('.tl-meta time')=='10:30')

    # Brew notes. A change from another device redraws the page under an open editor.
    pg.click('[data-act=note-edit][data-k=notes]'); pg.keyboard.type('Hello wrld'); pg.keyboard.press('ArrowLeft'); wait(3000)
    k=[k for k in rows if k[0]=='brews'][0]; d=json.loads(json.dumps(rows[k]['data'])); d['name']='From the phone'; rows[k]={'data':d,'updated_at':'other'}
    pg.evaluate("document.querySelector('#sync-chip').click()"); wait(900)
    ok('the other change arrived', pg.input_value('#f-name')=='From the phone')
    ok('the text and the cursor stayed', pg.input_value('#nx-notes')=='Hello wrld' and pg.evaluate("[document.activeElement.id, document.activeElement.selectionStart]")==['nx-notes',9])
    pg.click('[data-act=note-save][data-k=notes]'); wait(3200)
    ok('Save reaches the account, with the other change', stored('brews')['notes']=='Hello wrld' and stored('brews')['name']=='From the phone')
    pg.click('[data-act=note-edit][data-k=tasting]'); pg.goto(U+'#brews'); wait(); pg.go_back(); wait(500)
    ok('an editor left without a change is closed', not pg.locator('#nx-tasting').count())
    pg.locator('#sec-timeline').screenshot(path=sys.argv[1]+'/timeline.png') if len(sys.argv)>1 else None
    ok('no sideways scroll', pg.evaluate('document.documentElement.scrollWidth <= innerWidth'))

    # Recipe notes, and drafts at sign-out.
    pg.goto(U+'#recipe/house-pale-ale'); pg.click('[data-act=note-edit][data-k=notes]'); pg.fill('#nx-notes','Recipe note\nline two'); pg.click('[data-act=note-save]'); wait()
    ok('recipe notes', pg.inner_text('#note-notes .note-text')=='Recipe note\nline two')
    if len(sys.argv)>1: pg.click('[data-act=note-edit][data-k=notes]'); pg.locator('#note-notes').screenshot(path=sys.argv[1]+'/editor.png'); 
    else: pg.click('[data-act=note-edit][data-k=notes]')
    pg.fill('#nx-notes','draft'); wait(3000); pg.goto(U+'#settings/storage'); pg.click('[data-act=sb-signout]'); wait(600)
    ok('sign-out removes drafts', pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('gyle.draft.')).length")==0)

    # Refractometer: the original reading in Brix or as a gravity.
    pg.goto(U+'#tool/refrac'); wait(); out=lambda: pg.inner_text('#out-refrac'); before=out()
    pg.click('[data-act=by][data-v=sg]'); og=pg.input_value('#t-refrac-og')
    ok('Brix becomes gravity', og in ('1.048','1.049') and not pg.locator('#t-refrac-ob').count(), og)
    pg.fill('#t-refrac-og','1.060'); ok('OG is used as given', '1.060' in out() and out()!=before, out())
    pg.fill('#t-refrac-wcf','1.0'); ok('the correction factor leaves the OG alone', '1.060' in out(), out())
    pg.fill('#t-refrac-wcf','1.04'); pg.click('[data-act=by][data-v=brix]'); ok('and back to Brix', pg.input_value('#t-refrac-ob')=='15.3', pg.input_value('#t-refrac-ob'))
    if len(sys.argv)>1: pg.click('[data-act=by][data-v=sg]'); pg.screenshot(path=sys.argv[1]+'/refrac.png')
    print(out().replace('\n',' ')); ok('no page errors', not errs, errs); b.close()
print('All checks passed.')
