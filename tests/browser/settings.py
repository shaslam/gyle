# Browser test for Settings: the lists of equipment, water and devices, and the page of each entry.
# Needs: Python Playwright, Google Chrome at /usr/bin/google-chrome, and the app served on port 8765:
#   python3 -m http.server 8765   (from the repo root, in another terminal)
#   python3 tests/browser/settings.py
# It stops at the first check that fails.
import sys, json
from playwright.sync_api import sync_playwright
U='http://localhost:8765/'
def ok(what, cond, more=''):
    print('ok  ' if cond else 'FAIL', what, '' if cond else more, flush=True)
    if not cond: sys.exit(1)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':390,'height':844}); pg.set_default_timeout(5000)
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    wait=lambda ms=500: pg.wait_for_timeout(ms)
    shot=lambda name: pg.screenshot(path=f'{sys.argv[1]}/{name}.png') if len(sys.argv)>1 else None
    names=lambda: pg.eval_on_selector_all('.set-row','o=>o.map(x=>x.querySelector("strong").textContent+(x.querySelector(".pill")?"*":""))')
    saved=lambda: pg.evaluate("JSON.parse(localStorage.getItem('gyle.cache.v1')).settings.settings.data")
    pg.goto(U+'#settings/water'); wait(900)
    ok('no water yet', 'No water profiles yet' in pg.inner_text('#waters'))
    pg.click('[data-act=add-water]'); wait()
    ok('Add opens the new entry with its name selected', '#settings/water/w-' in pg.url and pg.evaluate("document.activeElement.id")=='f-waters-0-name' and pg.evaluate("getSelection().toString() || document.activeElement.selectionEnd > 0"))
    pg.keyboard.type('Leeds tap'); pg.fill('#f-waters-0-ca','42'); shot('water-item'); pg.click('.back'); wait()
    ok('the list shows the name and the numbers', names()==['Leeds tap*'] and 'Ca\u00a042' in pg.inner_text('.set-row') and not pg.locator('#waters input').count(), names())
    pg.click('[data-act=add-water]'); wait(); pg.keyboard.type('Spring'); pg.click('[data-act=default-water]'); pg.fill('#f-waters-1-mg','7'); pg.go_back(); wait()
    ok('two waters, the second is the default', names()==['Leeds tap','Spring*'], names()); shot('water-list')
    pg.click('.set-row >> nth=1'); wait(); ok('a press opens that one', pg.input_value('#f-waters-1-name')=='Spring' and pg.locator('#waters input').count()==7)
    pg.reload(); wait(900); ok('and it is there after a reload', pg.input_value('#f-waters-1-mg')=='7')
    pg.click('[data-act=drop-water]'); pg.click('[data-act=drop-water]'); wait()
    ok('Delete goes back to the list', pg.url.endswith('#settings/water') and names()==['Leeds tap*'] and len(saved()['waters'])==1, names())
    pg.go_back(); wait(); ok('a deleted entry says so', 'not here' in pg.inner_text('#view'))
    pg.goto(U+'#settings'); wait(); first=names(); ok('equipment is a list', len(first)==1 and first[0].endswith('*') and '%' in pg.inner_text('.set-row'), first); shot('equip-list')
    pg.click('.set-row'); wait(); ok('the only profile has no Delete', not pg.locator('[data-act=drop]').count())
    pg.click('[data-act=copy]'); wait(); ok('Duplicate opens the copy', pg.input_value('#f-profiles-1-name').endswith('(copy)'))
    pg.click('[data-act=default]'); pg.click('.back'); wait(); ok('the copy is the default', names()[1].endswith('(copy)*'), names())
    # Three brews that measured a lower efficiency and a higher boil-off than the profile says.
    pg.evaluate('''Promise.all([import('./js/store.js'), import('./js/calc.js'), import('./js/demo.js')]).then(([{ store }, C, { demoData }]) => {
      const s = store.get('settings','settings'), eq = s.profiles[1], recipe = Object.values(demoData().recipes)[0];
      const og = C.recipeStats({ ...recipe, efficiency: eq.efficiency - 5, batchSize: 20 }, eq).og;
      [1,2,3].forEach(i => store.put('brews', 'learn' + i, { name: 'Learn ' + i, recipe, equipment: eq, status: 'finished', brewDate: '2026-02-0' + i, recipeId: '', readings: [], checklist: {}, measured: { og, fermenterVol: 20, preBoilVol: 20 + eq.kettleLoss + (eq.boilOff + 1) * recipe.boilTime / 60 } }));
    })'''); wait()
    pg.goto(U+'#brew/learn2'); wait(); ok('a brew log points at the profile', 'Your last brews suggest efficiency of 67 %, not 72' in pg.inner_text('#pva'), pg.inner_text('#pva'))
    pg.click('#pva a'); wait(); ok('the profile shows the brews', pg.locator('.learn li').count()==6 and pg.locator('[data-act=learn]').count()==2, pg.inner_text('#learned')); 
    if len(sys.argv)>1: pg.screenshot(path=sys.argv[1]+'/learn.png', full_page=True)
    pg.click('[data-act=learn][data-k=efficiency]'); wait(); ok('Use changes the profile', saved()['profiles'][1]['efficiency']==67 and pg.input_value('#f-profiles-1-efficiency')=='67' and 'agree' in pg.inner_text('#learned'))
    pg.click('.back'); wait(); ok('the list still marks the boil-off', 'suggest a change' in pg.inner_text('.set-row >> nth=1'))
    pg.click('.set-row >> nth=1'); wait(); pg.click('[data-act=learn]'); wait(); pg.click('.back'); wait(); ok('and then nothing is left to change', 'suggest' not in pg.inner_text('#profiles') and saved()['profiles'][1]['boilOff']==4.5)
    pg.goto(U+'#settings/devices'); wait(); pg.click('[data-act=add-device]'); wait(); pg.fill('#f-devices-0-channel','123'); pg.click('.back'); wait()
    ok('devices', names()==['iSpindel'] and 'channel 123' in pg.inner_text('.set-row'), names())
    ok('no sideways scroll', pg.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    # Newer settings from a sync appear in an open list, and an edit does not bring the old ones back.
    pg.goto(U+'#settings/water'); wait()
    pg.evaluate("import('./js/store.js').then(m => { const d = JSON.parse(JSON.stringify(m.store.get('settings','settings'))); d.waters.push({ id: 'w-far', name: 'From the phone', ca: 1 }); m.store.put('settings','settings', d); })"); wait()
    ok('settings from elsewhere appear', names()==['Leeds tap*','From the phone'], names())
    ok('no page errors', not errs, errs); b.close()
print('All checks passed.')
