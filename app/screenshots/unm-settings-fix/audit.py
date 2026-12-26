#!/usr/bin/env python3
"""UnM 설정 화면 360/390 감사 하네스: 상태 주입 + 카테고리별 스크린샷 + overflow 측정."""
import json, sys, os, datetime
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:5200/"
EXE = os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell")
CATS = [("profile","내 프로필"),("group","그룹"),("record","기록"),("general","일반"),
        ("display","표시"),("layout","화면 배치"),("sound","소리"),("account","계정"),("info","정보")]

def make_state(extreme: bool):
    today = datetime.date.today()
    days = {}
    for i in range(0, 10):
        d = today - datetime.timedelta(days=i)
        n = [3,5,4,6,5,7,4,5,6,5][i]
        base = datetime.datetime(d.year, d.month, d.day, 9, 0)
        times = [int((base + datetime.timedelta(hours=k*1.7)).timestamp()*1000) for k in range(n)]
        days[d.isoformat()] = {"date": d.isoformat(), "times": times, "updatedAt": times[-1]}
    name = "가나다라마바사아자차카타파하가나다라마" if extreme else "유엔엠테스터"
    state = {
        "days": days,
        "settings": {"swirl": True, "hide": False, "activityShare": extreme,
                     "quitCampaign": True, "mode": "reduce", "shareCount": False,
                     "pacemaker": True, "pacemakerNameplate": True, "pacemakerInHide": False},
        "onboardingDone": True,
        "profile": {"name": name, "cushionColor": "#F3E5C8"},
        "friends": [],
    }
    prefs = {
        "statusMessage": ("오늘도옆자리를열심히지키고있는중입니다요정말로" if extreme else "옆자리를 지키는 중"),
        "statusEmoji": "🌿", "variant": "cushion", "presence": "online", "presenceMode": "auto",
        "musicShare": extreme, "musicTitle": ("아주긴곡제목을가진잔잔한피아노모음집라이브버전입니다" if extreme else ""),
        "bubbleSound": True, "soundVolume": 0.6, "characterScale": 1, "showNameplate": True,
        "bubbleDurationScale": 1, "bubbleScale": 1, "bubbleOpacity": 1, "bubbleTheme": "paper",
        "stagePosition": "bottom", "stageGatherNonce": 0, "stageOpacity": 1, "awayMinutes": 5,
        "quietMode": False, "darkMode": "light", "stageTheme": "auto", "activeGroupId": "beside",
    }
    now = int(datetime.datetime.now().timestamp()*1000)
    long_from = "아주긴이름을가진옆자리친구입니다" if extreme else "서연"
    long_file = ("2026년12월19일_회의록_최종본_진짜최종_수정완료_검토요청_첨부파일입니다.pdf"
                 if extreme else "회의록.pdf")
    chat = [
        {"id":"1","from":long_from,"mine":False,"kind":"text",
         "text":"오늘도 옆자리에서 응원하고 있어요. 길게 쓴 메시지도 요소 밖으로 나가면 안 돼요. 정말로요.","at":now-3600_000},
        {"id":"2","from":"나","mine":True,"kind":"text","text":"고마워요!","at":now-3500_000},
        {"id":"3","from":long_from,"mine":False,"kind":"file","text":long_file,
         "attachment":{"id":"att1","fileName":long_file,"mimeType":"application/pdf","size":1234567},"at":now-3400_000},
        {"id":"4","from":"나","mine":True,"kind":"file","text":long_file,
         "attachment":{"id":"att2","fileName":long_file,"mimeType":"text/plain","size":2048},"at":now-3300_000},
        {"id":"5","from":long_from,"mine":False,"kind":"text",
         "text":"SupercalifragilisticexpialidociousLongWordWithoutSpaces1234567890","at":now-3200_000},
    ]
    user = {"id":"u1","email":"tester@example.com","name":name,"friendCode":"UNM-TEST-1234",
            "activityShare": extreme, "activity": None, "characterVariant":"cushion","characterColor":"#F3E5C8"}
    return state, prefs, chat, user

def mock_api(route, extreme):
    url = route.request.url
    name = "가나다라마바사아자차카타파하가나다라마" if extreme else "유엔엠테스터"
    gname = "아주긴그룹이름을가진옆자리친구들의모임입니다" if extreme else "옆자리 친구들"
    member_name = "아주긴이름을가진그룹멤버입니다요" if extreme else "서연"
    user = {"id":"u1","email":"tester@example.com","name":name,"friendCode":"UNM-TEST-1234",
            "activityShare": extreme, "activity": None}
    group = {"id":"g1","name":gname,"ownerId":"u1","role":"owner","memberCount":3,"capacity":4,
             "visible":True,"inviteExpiresAt":None,
             "members":[
                 {"id":"u1","name":name,"role":"owner","characterVariant":"cushion","characterColor":"#F3E5C8","presence":"online","activityShare":extreme,"activity":None},
                 {"id":"u2","name":member_name,"role":"member","characterVariant":"sprout","characterColor":"#E4EBE2","presence":"away","activityShare":True,"activity":"카카오톡 하는 중"},
                 {"id":"u3","name":"지호","role":"member","characterVariant":"cloud","characterColor":"#DCE7EF","presence":"offline","activityShare":False,"activity":None},
             ]}
    if "/groups" in url and route.request.method == "GET":
        body = {"groups":[group]}
    elif "/me" in url and "/me/" not in url:
        body = {"user": user}
    elif "/friends" in url:
        body = {"friends":[
            {"id":"u2","display_name":member_name,"status":"accepted","direction":"incoming","i_share":1,"activityShare":True,"activity":"카카오톡 하는 중"},
            {"id":"u3","display_name":"지호","status":"pending","direction":"outgoing","i_share":0},
        ]}
    elif "/events" in url:
        body = {"events":[]}
    elif "/auth/providers" in url:
        body = {"email":True,"kakao":True,"google":True}
    elif "/app-config" in url:
        body = {}
    elif "/blocks" in url:
        body = {"blocks":[]}
    else:
        body = {"ok": True}
    route.fulfill(status=200, content_type="application/json", body=json.dumps(body, ensure_ascii=False))

MEASURE_JS = r"""
() => {
  const vw = window.innerWidth;
  const out = {vw, docScrollW: document.documentElement.scrollWidth,
               bodyScrollW: document.body.scrollWidth, overflowEls: [], ellipsisEls: [], clippedEls: [], heights: {}};
  const seen = new Set();
  document.querySelectorAll('.settings-screen *, .file-menu-sheet *, .attach-lightbox *').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    const cs = getComputedStyle(el);
    const label = el.tagName.toLowerCase() + '.' + (el.className && el.className.baseVal !== undefined ? '' : String(el.className).split(' ').join('.'));
    const text = (el.textContent || '').trim().slice(0, 40);
    if (cs.textOverflow === 'ellipsis' && text) {
      const k = label + text;
      if (!seen.has(k)) { seen.add(k); out.ellipsisEls.push({el: label, text, sw: el.scrollWidth, cw: el.clientWidth}); }
    }
    if (!el.closest('.settings-rail') && (r.right > vw + 1 || r.left < -1)) {
      out.overflowEls.push({el: label, text, left: Math.round(r.left), right: Math.round(r.right)});
    }
    if ((cs.overflowX === 'hidden' || cs.overflow === 'hidden') && el.scrollWidth > el.clientWidth + 1 && text && el.children.length === 0) {
      out.clippedEls.push({el: label, text, sw: el.scrollWidth, cw: el.clientWidth});
    }
  });
  ['.settings-preview','.layout-preview','.record-today','.setting-row-card','.friend-action-card','.chat-history-card'].forEach(sel => {
    const els = document.querySelectorAll('.settings-content ' + sel);
    if (els.length) out.heights[sel] = [...els].map(e => Math.round(e.getBoundingClientRect().height));
  });
  out.smallTargets = [];
  document.querySelectorAll('.settings-content button, .settings-content a.sub-btn').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.height < 44) out.smallTargets.push({el: String(el.className), text:(el.textContent||'').trim().slice(0,20), h: Math.round(r.height)});
  });
  return out;
}
"""

def run(outdir, extreme=False, widths=(360,390), logged_in=True):
    os.makedirs(outdir, exist_ok=True)
    state, prefs, chat, user = make_state(extreme)
    init = f"""
      localStorage.setItem('morakmorak:v1', {json.dumps(json.dumps(state, ensure_ascii=False))});
      localStorage.setItem('morakmorak:prefs:v1', {json.dumps(json.dumps(prefs, ensure_ascii=False))});
      localStorage.setItem('morakmorak:chat:v1', {json.dumps(json.dumps(chat, ensure_ascii=False))});
      {"localStorage.setItem('morakmorak:auth-token','test-token');" if logged_in else ""}
      {"localStorage.setItem('morakmorak:auth-user'," + json.dumps(json.dumps(user, ensure_ascii=False)) + ");" if logged_in else ""}
    """
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=EXE, args=["--no-sandbox","--force-color-profile=srgb"])
        for w in widths:
            ctx = browser.new_context(viewport={"width": w, "height": 780}, device_scale_factor=2,
                                      is_mobile=True, has_touch=True, locale="ko-KR", color_scheme="light")
            ctx.add_init_script(init)
            ctx.route("**morakmorak-api.minminy1346.workers.dev/**", lambda r: mock_api(r, extreme))
            page = ctx.new_page()
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_timeout(600)
            page.locator(".tabbar-btn").last.click()
            page.wait_for_timeout(400)
            page.get_by_role("button", name="설정 열기").click()
            page.wait_for_timeout(500)
            for cid, label in CATS:
                page.locator(f".settings-rail-btn[aria-label='{label}']").click()
                page.wait_for_timeout(450)
                page.evaluate("window.scrollTo(0,0)")
                page.wait_for_timeout(150)
                m = page.evaluate(MEASURE_JS)
                report[f"{w}-{cid}"] = m
                page.screenshot(path=f"{outdir}/{cid}-{w}.png", full_page=True)
                print(f"[{w} {label}] docW={m['docScrollW']} overflow={len(m['overflowEls'])} ellipsis={len(m['ellipsisEls'])} clipped={len(m['clippedEls'])} small={len(m['smallTargets'])} heights={m['heights']}", flush=True)
                for e in m['overflowEls'][:6]: print("   OVERFLOW", e)
                for e in m['ellipsisEls'][:6]: print("   ELLIPSIS", e)
                for e in m['clippedEls'][:6]: print("   CLIPPED", e)
                for e in m['smallTargets'][:6]: print("   SMALL", e)
            page.locator(".settings-rail-btn[aria-label='기록']").click()
            page.wait_for_timeout(400)
            chip = page.locator(".settings-history .file-chip").first
            if chip.count():
                chip.scroll_into_view_if_needed()
                chip.click()
                page.wait_for_timeout(500)
                m = page.evaluate(MEASURE_JS)
                report[f"{w}-filemenu"] = m
                page.screenshot(path=f"{outdir}/filemenu-{w}.png")
                print(f"[{w} 파일메뉴] overflow={len(m['overflowEls'])} ellipsis={len(m['ellipsisEls'])} clipped={len(m['clippedEls'])}", flush=True)
                for e in m['ellipsisEls'][:4]: print("   ELLIPSIS", e)
                for e in m['overflowEls'][:4]: print("   OVERFLOW", e)
            ctx.close()
        browser.close()
    with open(f"{outdir}/measure.json","w") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print("saved", outdir)

if __name__ == "__main__":
    outdir = sys.argv[1]
    extreme = len(sys.argv) > 2 and sys.argv[2] == "extreme"
    logged = not (len(sys.argv) > 3 and sys.argv[3] == "guest")
    run(outdir, extreme=extreme, logged_in=logged)
