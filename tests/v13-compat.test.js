import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

class MockApplicationV2 {
    async _prepareContext() {
        return {};
    }

    _onRender() {
    }
}

const HandlebarsApplicationMixin = (Base) => class extends Base {
};

const onceHooks = new Map();
const onHooks = new Map();
const registeredSettings = new Map();
const registeredMenus = new Map();
const settingValues = new Map();
let dialogV2Calls = [];
const notifications = {info: [], error: []};

globalThis.foundry = {
    applications: {
        api: {
            ApplicationV2: MockApplicationV2,
            HandlebarsApplicationMixin,
            DialogV2: {
                async wait(config) {
                    dialogV2Calls.push(config);
                    return null;
                }
            }
        }
    }
};

globalThis.Hooks = {
    once: (name, fn) => onceHooks.set(name, fn),
    on: (name, fn) => onHooks.set(name, fn)
};

globalThis.ui = {
    notifications: {
        info: (msg) => notifications.info.push(msg),
        error: (msg) => notifications.error.push(msg)
    }
};

globalThis.game = {
    system: {id: "cyberpunk-red-core"},
    user: {isGM: true},
    modules: new Map(),
    tables: {getName: () => null},
    packs: new Map(),
    settings: {
        register: (ns, key, cfg) => {
            registeredSettings.set(`${ns}.${key}`, cfg);
            if (!settingValues.has(`${ns}.${key}`)) {
                settingValues.set(`${ns}.${key}`, cfg.default);
            }
        },
        registerMenu: (ns, key, cfg) => registeredMenus.set(`${ns}.${key}`, cfg),
        get: (ns, key) => {
            const fullKey = `${ns}.${key}`;
            if (!settingValues.has(fullKey)) throw new Error(`Missing setting ${fullKey}`);
            return settingValues.get(fullKey);
        },
        set: async (ns, key, value) => {
            const fullKey = `${ns}.${key}`;
            settingValues.set(fullKey, value);
            registeredSettings.get(fullKey)?.onChange?.(value);
        }
    }
};

globalThis.PIXI = {
    Container: class {
        constructor() {
            this.destroyed = false;
            this.children = [];
            this.parent = null;
        }

        addChild(child) {
            child.parent = this;
            this.children.push(child);
            return child;
        }

        removeChildren() {
            const copy = [...this.children];
            this.children = [];
            return copy;
        }

        destroy() {
            this.destroyed = true;
        }
    }
};

const {CPRHoverInfo, CPRHoverSettingsMenu} = await import("../scripts/hover-info.js");

test("init skips registration on other systems and registers hooks + onChange invalidation on CPR", () => {
    onHooks.clear();
    registeredSettings.clear();
    game.system.id = "dnd5e";
    onceHooks.get("init")();
    assert.equal(onHooks.size, 0);
    assert.equal(registeredSettings.size, 0);

    game.system.id = "cyberpunk-red-core";
    onceHooks.get("init")();
    assert.ok(onHooks.has("hoverToken"));
    assert.ok(onHooks.has("canvasReady"));
    assert.ok(onHooks.has("canvasTearDown"));
    assert.ok(onHooks.has("closeSettingsConfig"));
    assert.equal(registeredMenus.get(`${CPRHoverInfo.ID}.settingsMenu`)?.type, CPRHoverSettingsMenu);

    // Every cached setting invalidates the settings/exclusions cache via onChange
    CPRHoverInfo.settingsCache = {stale: true};
    CPRHoverInfo.exclusionCache = {stale: true};
    registeredSettings.get(`${CPRHoverInfo.ID}.weaponWordExclusions`).onChange("foo");
    assert.equal(CPRHoverInfo.settingsCache, null);
    assert.equal(CPRHoverInfo.exclusionCache, null);
});

test("parseDVResult handles Foundry v13 description/name without touching deprecated text, plus v12 text fallback", () => {
    let touchedDeprecatedText = false;
    const v13HtmlResult = {
        description: "<p>15</p>",
        name: "",
        get text() {
            touchedDeprecatedText = true;
            return "99";
        }
    };
    assert.equal(CPRHoverInfo.parseDVResult(v13HtmlResult), 15);
    assert.equal(touchedDeprecatedText, false);

    const v13NameResult = {description: "<p></p>", name: "20"};
    assert.equal(CPRHoverInfo.parseDVResult(v13NameResult), 20);

    const v13NotApplicable = {description: "<p>N/A</p>", name: ""};
    assert.equal(CPRHoverInfo.parseDVResult(v13NotApplicable), -1);

    const v12Result = {text: "17"};
    assert.equal(CPRHoverInfo.parseDVResult(v12Result), 17);

    assert.equal(CPRHoverInfo.parseDVResult(null), -1);
});

test("getDV falls back to cyberpunk-red-core.internal_dv-tables and indexes unindexed packs", async () => {
    CPRHoverInfo.DV_CACHE.clear();
    let indexedCalls = 0;
    const fakePack = {
        indexed: false,
        index: {
            getName: (name) => name === "DV Pistol" ? {_id: "tbl1"} : null
        },
        async getIndex() {
            indexedCalls++;
            this.indexed = true;
        },
        async getDocument(id) {
            assert.equal(id, "tbl1");
            return {
                name: "DV Pistol",
                getResultsForRoll: (dist) => dist <= 6 ? [{description: "<p>13</p>", name: ""}] : [{
                    description: "N/A",
                    name: ""
                }]
            };
        }
    };

    game.packs = new Map([["cyberpunk-red-core.internal_dv-tables", fakePack]]);
    assert.equal(await CPRHoverInfo.getDV("DV Pistol", 5), 13);
    assert.equal(indexedCalls, 1);
    assert.equal(await CPRHoverInfo.getDV("DV Pistol", 500), -1);
});

test("CPRHoverSettingsMenu extends ApplicationV2, uses .hbs template, and protects GM-only settings on submit", async () => {
    assert.ok(CPRHoverSettingsMenu.prototype instanceof MockApplicationV2);
    assert.equal(CPRHoverSettingsMenu.DEFAULT_OPTIONS.tag, "form");
    assert.equal(CPRHoverSettingsMenu.PARTS.form.template, "modules/mmutons-cpr-hover-info/templates/settings-menu.hbs");

    const hbs = fs.readFileSync(new URL("../templates/settings-menu.hbs", import.meta.url), "utf8");
    assert.ok(!hbs.includes("<form"), "ApplicationV2 with tag:'form' must not nest a <form> inside the template");
    assert.match(hbs, /\{\{\s*checked\s+showHoverInfo\s*\}\}/);
    assert.match(hbs, /\{\{\s*#unless\s+isGM\s*\}\}\s*disabled\s*\{\{\s*\/unless\s*\}\}/);

    settingValues.set(`${CPRHoverInfo.ID}.skillBasedInfo`, true);
    settingValues.set(`${CPRHoverInfo.ID}.showHoverInfo`, true);

    game.user.isGM = false;
    await CPRHoverSettingsMenu.DEFAULT_OPTIONS.form.handler(null, null, {
        object: {showHoverInfo: false, skillBasedInfo: false}
    });
    assert.equal(settingValues.get(`${CPRHoverInfo.ID}.showHoverInfo`), false);
    assert.equal(settingValues.get(`${CPRHoverInfo.ID}.skillBasedInfo`), true);

    game.user.isGM = true;
    await CPRHoverSettingsMenu.DEFAULT_OPTIONS.form.handler(null, null, {
        object: {skillBasedInfo: false}
    });
    assert.equal(settingValues.get(`${CPRHoverInfo.ID}.skillBasedInfo`), false);
});

test("checkDiwakoConflict uses DialogV2.wait and reads checkbox via button.form", async () => {
    dialogV2Calls = [];
    settingValues.set(`${CPRHoverInfo.ID}.dismissedDiwakoWarning`, false);
    settingValues.set("diwako-cpred-additions.showDVDisplay", true);
    game.modules = new Map([["diwako-cpred-additions", {active: true}]]);

    await CPRHoverInfo.checkDiwakoConflict();
    assert.equal(dialogV2Calls.length, 1);
    assert.equal(dialogV2Calls[0].rejectClose, false);

    const disableBtn = dialogV2Calls[0].buttons.find((b) => b.action === "disable");
    const mockButton = {
        form: {
            querySelector: (sel) => sel === "#cpr-hover-dismiss-warning" ? {checked: true} : null
        }
    };
    await disableBtn.callback({}, mockButton);
    assert.equal(settingValues.get("diwako-cpred-additions.showDVDisplay"), false);
    assert.equal(settingValues.get(`${CPRHoverInfo.ID}.dismissedDiwakoWarning`), true);
});

test("getDistance passes 2D points to measurePath and adds elevation, while canvas lifecycle cleans up safely", () => {
    let measuredWaypoints = null;
    globalThis.canvas = {
        grid: {
            measurePath(waypoints) {
                measuredWaypoints = waypoints;
                return {distance: 3};
            }
        },
        app: {
            ticker: {
                remove() {
                }
            }
        },
        controls: new PIXI.Container(),
        stage: {
            listeners: [],
            on(ev, fn) {
                this.listeners.push([ev, fn]);
            },
            off(ev, fn) {
                this.listeners = this.listeners.filter(([e, f]) => !(e === ev && f === fn));
            }
        }
    };

    const dist = CPRHoverInfo.getDistance(
        {center: {x: 10, y: 20, elevation: 999}, document: {elevation: 0}},
        {center: {x: 30, y: 40, elevation: 999}, document: {elevation: 4}}
    );
    assert.deepEqual(measuredWaypoints, [{x: 10, y: 20}, {x: 30, y: 40}]);
    assert.equal(dist, 5);

    // canvasReady must not accumulate duplicate pointerleave listeners
    const onCanvasReady = onHooks.get("canvasReady");
    onCanvasReady(canvas);
    onCanvasReady(canvas);
    assert.equal(canvas.stage.listeners.length, 1);

    // clearTargetLine must not throw on already-destroyed graphics
    let destroyCalls = 0;
    CPRHoverInfo.targetLine = {
        destroyed: true,
        destroy() {
            destroyCalls++;
        }
    };
    CPRHoverInfo.clearTargetLine();
    assert.equal(destroyCalls, 0);
    assert.equal(CPRHoverInfo.targetLine, null);
});

test("initFont builds Tektur BitmapFont with Cyrillic glyphs and createText falls back to Tektur PIXI.Text for unmapped chars", async () => {
    const loadCalls = [];
    let bitmapFromCall = null;
    globalThis.document = {
        fonts: {
            async load(font, text) {
                loadCalls.push([font, text]);
                return [];
            },
            ready: Promise.resolve()
        }
    };

    const resolveChars = (chars) => {
        const map = {};
        for (const item of chars) {
            if (Array.isArray(item)) {
                for (let cp = item[0].charCodeAt(0); cp <= item[1].charCodeAt(0); cp++) {
                    map[cp] = true;
                }
            } else {
                for (const ch of item) map[ch.codePointAt(0)] = true;
            }
        }
        return map;
    };

    globalThis.PIXI.BitmapFont = {
        available: {},
        from(name, style, options) {
            bitmapFromCall = {name, style, options};
            const font = {chars: resolveChars(options.chars)};
            this.available[name] = font;
            return font;
        }
    };
    globalThis.PIXI.BitmapText = class {
        constructor(text, style) {
            this.text = text;
            this.style = style;
        }
    };
    globalThis.PIXI.Text = class {
        constructor(text, style) {
            this.text = text;
            this.style = style;
        }
    };

    CPRHoverInfo.fontReady = false;
    await CPRHoverInfo.initFont();

    assert.equal(CPRHoverInfo.fontReady, true);
    assert.equal(loadCalls.length, 1);
    assert.match(loadCalls[0][0], /Tektur/);
    assert.match(loadCalls[0][1], /[\u0400-\u04FF]/);
    assert.equal(bitmapFromCall.style.fontFamily, "Tektur");
    assert.equal(bitmapFromCall.options.textureWidth, 1024);

    const ruText = CPRHoverInfo.createText("Тяжёлый пистолет «Ёжик» №1: DV ", 24, {maxWidth: 400});
    assert.ok(ruText instanceof PIXI.BitmapText);
    assert.equal(ruText.style.fontName, CPRHoverInfo.FONT);
    assert.equal(ruText.maxWidth, 400);

    const fallbackText = CPRHoverInfo.createText("Katanā ★", 26, {maxWidth: 300, tint: 0x00FF00});
    assert.ok(fallbackText instanceof PIXI.Text);
    assert.equal(fallbackText.style.fontFamily, "Tektur");
    assert.equal(fallbackText.style.wordWrap, true);
    assert.equal(fallbackText.style.wordWrapWidth, 300);
    assert.equal(fallbackText.tint, 0x00FF00);
    assert.ok(fallbackText.resolution >= 2);
});
