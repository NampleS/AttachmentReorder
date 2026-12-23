/**
 * @name AttachmentReorder
 * @description 메시지 입력칸에 올려 둔 첨부 파일(이미지 등)을 마우스로 끌어서 보낼 순서를 바꿉니다. "눌러서 말하기가 활성화되어 있지만 단축키가 설정되지 않았습니다" 상단 알림도 숨깁니다.
 * @version 1.1.0
 * @author NampleS
 * @source https://github.com/NampleS/AttachmentReorder
 */

const { Webpack, ReactUtils, DOM, UI, Data, Patcher, React } = BdApi;
const NAME = "AttachmentReorder";

// 자동 업데이트(GitHub). 아래 공개 열쇠로 서명이 확인된 파일만 설치한다.
// 열쇠 값은 tools/push-plugin.mjs 가 채운다. 손으로 고치지 말 것.
const UPDATE_PUBLIC_KEY = "MCowBQYDK2VwAyEAp3KBJ3S2WhbzURZ/1C4TLcTeBnPVj21uYzKP/4BvhI8=";
const UPDATE_RAW_BASE = "https://raw.githubusercontent.com/NampleS/AttachmentReorder/main";
const UPDATE_EVERY = 6 * 60 * 60 * 1000;

const DEFAULTS = { reorder: true, hidePttNotice: true, autoUpdate: true };
// "눌러서 말하기가 활성화되어 있지만 단축키가 설정되지 않았습니다" 알림의 내부 이름(화면 언어와 무관)
const PTT_NOTICE = "PTT_NO_KEYBIND_WARNING";
const DRAG_THRESHOLD = 6;   // 이만큼(px) 움직여야 끌기로 본다 — 그냥 클릭과 구분
const EDGE = 48;            // 목록 끝에서 이 거리 안이면 자동 스크롤
const SCROLL_SPEED = 14;

const CSS = `
.ar-ghost {
    position: fixed; z-index: 10000; pointer-events: none; margin: 0 !important;
    opacity: .9; transform: rotate(-2deg) scale(1.03);
    box-shadow: 0 10px 28px rgba(0,0,0,.45); border-radius: 8px;
    transition: transform .08s ease;
}
.ar-source { opacity: .3 !important; }
.ar-marker {
    position: fixed; z-index: 10001; pointer-events: none; width: 4px; border-radius: 2px;
    background: var(--brand-500, var(--control-brand-foreground, #5865f2));
    box-shadow: 0 0 10px var(--brand-500, #5865f2);
}
.ar-dragging, .ar-dragging * { cursor: grabbing !important; user-select: none !important; }
`;

/* ---------- 디스코드 내부 ---------- */

const Stores = {
    get uploads() { return Webpack.getStore("UploadAttachmentStore"); },
    get channel() { return Webpack.getStore("SelectedChannelStore"); },
    get dispatcher() { return Webpack.getStore("UserStore")?._dispatcher; }
};

/** 첨부 목록(ul) 찾기: 클래스 이름이 바뀌어도 되게 두 가지로 */
function findList(el) {
    return el?.closest?.('[class*="channelAttachmentArea"]') || null;
}

function itemsOf(list) {
    return Array.from(list.children).filter(c => c.nodeType === 1 && c.getBoundingClientRect().width > 0);
}

/** DOM 요소 → React 속성에서 업로드 정보 꺼내기 */
function fiberProps(el, test, maxUp = 30) {
    let f = ReactUtils.getInternalInstance(el);
    for (let i = 0; f && i < maxUp; i++, f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof p === "object" && test(p)) return p;
    }
    return null;
}

/** 이 목록이 어느 채널·어느 입력칸(draftType)의 것인지 */
function listContext(list, items) {
    let channelId = null, draftType = null;
    for (const el of [items[0], list].filter(Boolean)) {
        const p = fiberProps(el, p => p.channelId != null && p.draftType != null);
        if (p) { channelId = p.channelId; draftType = p.draftType; break; }
    }
    if (channelId == null) {
        const p = items[0] && fiberProps(items[0], p => p.upload?.channelId != null);
        if (p) channelId = p.upload.channelId;
    }
    channelId ??= Stores.channel?.getChannelId();
    draftType ??= 0;
    return { channelId, draftType };
}

function uploadIdOf(item) {
    const p = fiberProps(item, p => p.upload && p.upload.id != null, 12);
    return p ? p.upload.id : null;
}

function getUploads(channelId, draftType) {
    try { return Stores.uploads?.getUploads(channelId, draftType) ?? []; } catch { return []; }
}

/** 순서 바꾸기: 저장소에 새 배열을 넣는다 */
function applyOrder(channelId, draftType, newUploads) {
    const D = Stores.dispatcher;
    if (!D) throw new Error("Dispatcher를 찾지 못했습니다.");
    D.dispatch({ type: "UPLOAD_ATTACHMENT_SET_UPLOADS", channelId, draftType, uploads: newUploads, resetState: false });
    const now = getUploads(channelId, draftType).map(u => u.id).join(",");
    return now === newUploads.map(u => u.id).join(",");
}

/* ---------- 자동 업데이트 ---------- */

function cmpVersion(a, b) {
    const pa = String(a || "0").split(".").map(n => parseInt(n, 10) || 0);
    const pb = String(b || "0").split(".").map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d) return d < 0 ? -1 : 1;
    }
    return 0;
}

/** 노드 https 로 받는다(디스코드 화면의 접속 제한을 받지 않음) */
function fetchText(url) {
    return new Promise((resolve, reject) => {
        const req = require("https").get(url, { headers: { "User-Agent": NAME + "-Updater", "Cache-Control": "no-cache" } }, res => {
            if (res.statusCode !== 200) { res.resume(); return reject(new Error("HTTP " + res.statusCode)); }
            let data = "";
            res.setEncoding("utf8");
            res.on("data", c => { data += c; });
            res.on("end", () => resolve(data));
            res.on("error", reject);
        });
        req.on("error", reject);
        req.setTimeout(30000, () => { req.destroy(); reject(new Error("시간 초과")); });
    });
}

function b64ToBytes(b64) {
    return Uint8Array.from(atob(String(b64 || "").trim()), c => c.charCodeAt(0));
}

/** 제작자 서명이 맞으면 true. 노드 crypto 를 먼저 쓰고, 없으면 웹 crypto 로 확인 */
async function verifySignature(text, sigB64) {
    if (!UPDATE_PUBLIC_KEY || !sigB64) return false;
    const data = new TextEncoder().encode(text), sig = b64ToBytes(sigB64), spki = b64ToBytes(UPDATE_PUBLIC_KEY);
    try {
        const nc = require("crypto");
        if (typeof nc?.verify === "function") return nc.verify(null, data, nc.createPublicKey({ key: spki, format: "der", type: "spki" }), sig);
    } catch {}
    const key = await crypto.subtle.importKey("spki", spki, { name: "Ed25519" }, false, ["verify"]);
    return crypto.subtle.verify({ name: "Ed25519" }, key, sig, data);
}

/* ---------- 플러그인 ---------- */

module.exports = class AttachmentReorder {
    constructor() {
        this.version = "1.1.0";
        this.settings = { ...DEFAULTS, ...Data.load(NAME, "settings") };
    }

    start() {
        this.startNotice();
        this.startUpdates();
        DOM.addStyle(NAME, CSS);
        this.onDown = this.onDown.bind(this);
        this.onMove = this.onMove.bind(this);
        this.onUp = this.onUp.bind(this);
        this.onKey = this.onKey.bind(this);
        this.onDragStart = this.onDragStart.bind(this);
        this.onClickCapture = this.onClickCapture.bind(this);
        document.addEventListener("pointerdown", this.onDown, true);
        document.addEventListener("dragstart", this.onDragStart, true);
        document.addEventListener("click", this.onClickCapture, true);
    }

    stop() {
        this.stopUpdates();
        this.stopNotice();
        this.cancel();
        document.removeEventListener("pointerdown", this.onDown, true);
        document.removeEventListener("dragstart", this.onDragStart, true);
        document.removeEventListener("click", this.onClickCapture, true);
        DOM.removeStyle(NAME);
    }

    /* ----- 상단 알림 숨기기 ----- */

    /** 디스코드가 "지금 띄울 알림"을 물을 때, 이 알림일 때만 '없음'으로 답한다. 다른 알림과 마이크 설정은 그대로다. */
    startNotice() {
        const store = this.noticeStore = Webpack.getStore("NoticeStore");
        if (!store) return console.warn(`[${NAME}] NoticeStore를 찾지 못해 알림 숨기기는 쉽니다.`);
        const hidden = notice => this.settings.hidePttNotice && notice?.type === PTT_NOTICE;
        const original = store.getNotice;
        Patcher.after(NAME, store, "getNotice", (_, __, notice) => hidden(notice) ? null : notice);
        Patcher.after(NAME, store, "hasNotice", (_, __, has) => has && !hidden(original.call(store)));
        store.emitChange();
    }

    stopNotice() {
        Patcher.unpatchAll(NAME);
        this.noticeStore?.emitChange();
    }

    /* ----- 자동 업데이트 ----- */

    startUpdates() {
        this.updateFirst = setTimeout(() => this.checkUpdate(false), 12000);
        this.updateTimer = setInterval(() => this.checkUpdate(false), UPDATE_EVERY);
    }

    stopUpdates() {
        clearTimeout(this.updateFirst);
        clearInterval(this.updateTimer);
    }

    async checkUpdate(manual) {
        if (this.updating || (!manual && !this.settings.autoUpdate)) return;
        this.updating = true;
        try {
            const meta = JSON.parse(await fetchText(`${UPDATE_RAW_BASE}/version.json?t=${Date.now()}`));
            if (!meta?.version) throw new Error("새 버전 정보를 읽지 못했습니다.");
            if (cmpVersion(meta.version, this.version) <= 0) {
                if (manual) UI.showToast(`이미 최신 버전입니다 (v${this.version})`, { type: "info" });
                return;
            }
            const text = await fetchText(`${UPDATE_RAW_BASE}/${NAME}.plugin.js?t=${Date.now()}`);
            if (text.match(/@version\s+([0-9][0-9.]*)/)?.[1] !== meta.version) throw new Error("받은 파일의 버전이 맞지 않습니다.");
            if (!text.includes("module.exports = class " + NAME)) throw new Error("받은 파일이 이 플러그인이 아닙니다.");
            if (!await verifySignature(text, meta.sig)) throw new Error("제작자 서명이 맞지 않아 설치하지 않았습니다.");

            const target = require("path").join(BdApi.Plugins.folder, BdApi.Plugins.get(NAME)?.filename || NAME + ".plugin.js");
            UI.showToast(`${NAME} v${this.version} → v${meta.version} 업데이트`, { type: "success", timeout: 6000 });
            // 제자리에 덮어쓴다. 이름을 바꿔 끼우면 BetterDiscord가 플러그인을 꺼 버린다.
            require("fs").writeFileSync(target, text, "utf8");
            setTimeout(() => {
                if (BdApi.Plugins.isLoaded?.(NAME) && !BdApi.Plugins.isEnabled(NAME)) BdApi.Plugins.enable(NAME);
            }, 4000);
        } catch (err) {
            console.warn(`[${NAME}] 업데이트 확인 실패`, err);
            if (manual) UI.showToast(`업데이트 실패: ${err.message}`, { type: "error", timeout: 8000 });
        } finally {
            this.updating = false;
        }
    }

    /* ----- 설정 화면 ----- */

    getSettingsPanel() {
        const toggle = (id, name, note) => ({ type: "switch", id, name, note, value: this.settings[id] });
        return UI.buildSettingsPanel({
            settings: [
                toggle("reorder", "첨부 순서 바꾸기", "입력칸에 올린 첨부 파일을 끌어서 순서를 바꿉니다."),
                toggle("hidePttNotice", "눌러서 말하기 단축키 알림 숨기기", "\"눌러서 말하기가 활성화되어 있지만 단축키가 설정되지 않았습니다\" 상단 알림을 숨깁니다."),
                toggle("autoUpdate", "자동 업데이트", "새 버전이 나오면 서명을 확인한 뒤 알아서 설치합니다."),
                { type: "custom", id: "check", name: `현재 버전 v${this.version}`, note: "", children: React.createElement(BdApi.Components.Button, { onClick: () => this.checkUpdate(true) }, "지금 업데이트 확인") }
            ],
            onChange: (_, id, value) => {
                if (!(id in DEFAULTS)) return;
                this.settings[id] = value;
                Data.save(NAME, "settings", this.settings);
                if (id === "hidePttNotice") this.noticeStore?.emitChange();
            }
        });
    }

    /* ----- 끌기 ----- */

    /** 첨부 칸 안 이미지의 기본 HTML 끌기는 막는다(디스코드 '파일 올리기' 화면이 뜨지 않게) */
    onDragStart(e) {
        if (this.settings.reorder && findList(e.target)) e.preventDefault();
    }

    /** 끌고 난 직후의 클릭은 무시(미리보기가 열리거나 단추가 눌리지 않게) */
    onClickCapture(e) {
        if (this.swallowClick && Date.now() - this.swallowClick < 400) {
            e.preventDefault(); e.stopPropagation();
        }
        this.swallowClick = 0;
    }

    onDown(e) {
        if (e.button !== 0 || this.s || !this.settings.reorder) return;
        const list = findList(e.target);
        if (!list) return;
        // 눈·연필·휴지통 단추줄과 글 입력칸은 그대로 동작하게
        // (이미지 자체도 '누르면 미리보기' 단추라서 role=button 전체를 막으면 끌 수가 없다)
        if (e.target.closest('[class*="actionBar"], button, a, input, textarea, [contenteditable="true"]')) return;
        const items = itemsOf(list);
        const item = items.find(it => it.contains(e.target));
        if (!item || items.length < 2) return;

        this.s = { list, item, items, from: items.indexOf(item), x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false, pointerId: e.pointerId };
        window.addEventListener("pointermove", this.onMove, true);
        window.addEventListener("pointerup", this.onUp, true);
        window.addEventListener("pointercancel", this.onUp, true);
        window.addEventListener("keydown", this.onKey, true);
    }

    begin() {
        const s = this.s;
        const r = s.item.getBoundingClientRect();
        s.dx = s.x0 - r.left; s.dy = s.y0 - r.top;
        s.ghost = s.item.cloneNode(true);
        s.ghost.classList.add("ar-ghost");
        Object.assign(s.ghost.style, { width: r.width + "px", height: r.height + "px", left: r.left + "px", top: r.top + "px" });
        s.ghost.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
        document.body.appendChild(s.ghost);
        s.marker = document.createElement("div");
        s.marker.className = "ar-marker";
        document.body.appendChild(s.marker);
        s.item.classList.add("ar-source");
        document.documentElement.classList.add("ar-dragging");
        s.scroller = this.findScroller(s.list);
        s.active = true;
        const tick = () => { if (this.s?.active) { this.autoScroll(); this.update(); this.raf = requestAnimationFrame(tick); } };
        this.raf = requestAnimationFrame(tick);
    }

    findScroller(el) {
        for (let n = el; n && n !== document.body; n = n.parentElement) {
            const st = getComputedStyle(n);
            if (/(auto|scroll)/.test(st.overflowX) && n.scrollWidth > n.clientWidth + 1) return n;
        }
        return el;
    }

    onMove(e) {
        const s = this.s;
        if (!s || e.pointerId !== s.pointerId) return;
        s.x = e.clientX; s.y = e.clientY;
        if (!s.active) {
            if (Math.hypot(s.x - s.x0, s.y - s.y0) < DRAG_THRESHOLD) return;
            this.begin();
        }
        e.preventDefault();
        this.update();
    }

    autoScroll() {
        const s = this.s, sc = s.scroller;
        if (!sc) return;
        const r = sc.getBoundingClientRect();
        if (s.x < r.left + EDGE) sc.scrollLeft -= SCROLL_SPEED * Math.min(1, (r.left + EDGE - s.x) / EDGE);
        else if (s.x > r.right - EDGE) sc.scrollLeft += SCROLL_SPEED * Math.min(1, (s.x - (r.right - EDGE)) / EDGE);
    }

    /** 놓을 자리(0..n) = 손가락이 몇 번째 칸의 가운데를 지났는가 */
    update() {
        const s = this.s;
        s.ghost.style.left = (s.x - s.dx) + "px";
        s.ghost.style.top = (s.y - s.dy) + "px";
        const rects = s.items.map(it => it.getBoundingClientRect());
        // 줄바꿈된 목록도 고려: 같은 줄(세로 범위 안)에서 가운데 비교
        let to = rects.length;
        for (let i = 0; i < rects.length; i++) {
            const r = rects[i];
            const sameRowOrBelow = s.y < r.bottom;
            if (sameRowOrBelow && (s.y < r.top || s.x < r.left + r.width / 2)) { to = i; break; }
        }
        s.to = to;
        const ref = rects[Math.min(to, rects.length - 1)];
        const gapX = to < rects.length ? ref.left - 5 : ref.right + 3;
        const clip = (s.scroller || s.list).getBoundingClientRect();
        const x = Math.max(clip.left, Math.min(clip.right - 4, gapX));
        Object.assign(s.marker.style, { left: x + "px", top: ref.top + "px", height: ref.height + "px" });
        const noChange = to === s.from || to === s.from + 1;
        s.marker.style.display = noChange ? "none" : "";
    }

    onKey(e) {
        if (e.key === "Escape" && this.s) { e.preventDefault(); e.stopPropagation(); this.cancel(); }
    }

    onUp(e) {
        const s = this.s;
        if (!s || (e.pointerId != null && e.pointerId !== s.pointerId)) return;
        // 놓을 자리는 마지막으로 움직인 곳이 아니라 손을 뗀 곳으로 정한다
        if (s.active && e.type === "pointerup") { s.x = e.clientX; s.y = e.clientY; this.update(); }
        const wasActive = s.active, to = s.to, from = s.from;
        this.cancel();
        if (!wasActive || e.type === "pointercancel") return;
        this.swallowClick = Date.now();
        if (to == null || to === from || to === from + 1) return;
        this.reorder(s, from, to);
    }

    reorder(s, from, to) {
        try {
            const { channelId, draftType } = listContext(s.list, s.items);
            const uploads = getUploads(channelId, draftType);
            if (uploads.length !== s.items.length) throw new Error(`첨부 개수가 맞지 않습니다 (화면 ${s.items.length}, 저장소 ${uploads.length}).`);

            // 화면 칸 → 업로드 항목: id로 짝짓고, 못 찾으면 같은 순번
            const ids = s.items.map(uploadIdOf);
            const byId = new Map(uploads.map(u => [u.id, u]));
            const ordered = ids.every(id => id != null && byId.has(id)) ? ids.map(id => byId.get(id)) : uploads.slice();

            const moved = ordered.splice(from, 1)[0];
            ordered.splice(to > from ? to - 1 : to, 0, moved);
            if (!applyOrder(channelId, draftType, ordered)) throw new Error("디스코드가 새 순서를 받아들이지 않았습니다.");
        } catch (err) {
            console.error(`[${NAME}]`, err);
            UI.showToast(`순서를 바꾸지 못했습니다: ${err.message}`, { type: "error" });
        }
    }

    cancel() {
        const s = this.s;
        if (!s) return;
        cancelAnimationFrame(this.raf);
        s.ghost?.remove();
        s.marker?.remove();
        s.item.classList.remove("ar-source");
        document.documentElement.classList.remove("ar-dragging");
        window.removeEventListener("pointermove", this.onMove, true);
        window.removeEventListener("pointerup", this.onUp, true);
        window.removeEventListener("pointercancel", this.onUp, true);
        window.removeEventListener("keydown", this.onKey, true);
        this.s = null;
    }
};
