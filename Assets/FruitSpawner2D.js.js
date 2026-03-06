// FruitSpawner2D.js
// Multi-fruit 2D Fruit Ninja (full/left/right textures per fruit type based on naming).
// Fixes "both halves show same image" by CLONING material per instance (avoids shared material override).
//
// Naming rule in allFruitTextures:
//   <type>_full, <type>_left, <type>_right
//
// Lives system (CROSSES SHOW LOST LIVES):
// - Start with maxLives (default 3)
// - Lose 1 life when a FULL fruit despawns due to leaving bounds (or timeout failsafe)
// - Crosses show LOST lives: 0..3 crosses appear as you miss fruits
// - Stop spawning when lives reach 0
//
// Side launch:
// - Some fruits spawn from LEFT->RIGHT or RIGHT->LEFT
// - Spawn height in a Y band (sideMinY..sideMaxY) e.g. 30%..60%
// - Parabolic arc via gravity (same gravity as normal)
//
// Start gate (CUT APPLE TO START):
// - Show StartUI until user SWIPES through StartApple (segment intersection + min distance)
// - Only then: show ScoreUI + LivesUI, start spawning, enable cutting.
//
// DEBUGGING:
// - Master switch: debugPrints
// - Per-feature toggles: debugStartGate/debugCuts/debugSpawns/debugMisses/debugLives
// - Optional throttle: debugThrottle + debugPrintEverySec
//
// @input Asset.ObjectPrefab fruitPrefab
// @input Asset.ObjectPrefab halfFruitPrefab
// @input SceneObject spawnRegionObject
//
// Multi-fruit textures
/// @input Asset.Texture[] allFruitTextures
//
// UI (text)
/// @input Component.Text scoreText
/// @input Component.Text comboText
//
// UI roots (toggle visibility when game starts)
/// @input SceneObject scoreUIRoot
/// @input SceneObject livesUIRoot
//
// Start gate UI
/// @input SceneObject startUI
/// @input Component.ScreenTransform startAppleTransform
/// @input float startSwipeMinDist = 0.06      // 0..1 screen units; higher = harder to start
/// @input float startAppleHitScale = 0.55     // 0..1; smaller = must swipe closer to center
//
// Lives UI (drag your Life1/Life2/Life3 objects here)
/// @input int maxLives = 3
/// @input SceneObject life1
/// @input SceneObject life2
/// @input SceneObject life3
/// @input bool loseLifeOnTimeout = true
//
// Nose tracking
/// @input Component.Head headBinding
/// @input int landmarkIndex = 30
/// @input float noseSmooth = 0.2
//
// Cutting
/// @input float cutRadius = 0.08
/// @input Component.ScreenTransform shurikenTransform
/// @input float shurikenHitScale = 0.55
/// @input float shurikenRadiusFallback = 0.03
//
// Spawning (BOTTOM)
/// @input float spawnInterval = 0.8
/// @input float minSpawnX = 0.15
/// @input float maxSpawnX = 0.85
/// @input float spawnY = 0.95
//
// Avoid center band for bottom launches (prevents insta-cut at nose)
/// @input float avoidCenterMinX = 0.40
/// @input float avoidCenterMaxX = 0.60
//
// Side launch controls
/// @input bool enableSideLaunch = true
/// @input float sideLaunchChance = 0.40
/// @input float sideMinY = 0.30
/// @input float sideMaxY = 0.60
/// @input float sideStartOffset = 0.10
/// @input float sideMinVx = 0.55
/// @input float sideMaxVx = 1.05
/// @input float sideMinVy = -0.90
/// @input float sideMaxVy = -0.40
//
// Fruit motion (BOTTOM)
/// @input float minVx = -0.35
/// @input float maxVx = 0.35
/// @input float initialVy = -1.80
/// @input float gravity = 3.40
/// @input float maxAge = 5.0
//
// Halves motion
/// @input float halfKickX = 0.55
/// @input float halfKickY = -0.55
/// @input float halfMaxAge = 2.2
//
// Combo
/// @input float comboWindow = 0.7
/// @input float comboShowTime = 0.6
//
// Debug
/// @input bool debugPrints = false
/// @input bool debugThrottle = true
/// @input float debugPrintEverySec = 0.25
/// @input bool debugStartGate = false
/// @input bool debugCuts = false
/// @input bool debugSpawns = false
/// @input bool debugMisses = false
/// @input bool debugLives = false

var timer = 0.0;

var fruits = []; // { so, tr, img, pos, vel, age, fruitKey }
var halves = []; // { so, tr, img, pos, vel, age }

var hasNose = false;
var nosePos = new vec2(0.5, 0.5);
var nosePosSmoothed = new vec2(0.5, 0.5);
var prevNosePos = null;

var score = 0;
var lastCutTime = -999.0;
var comboCount = 0;
var comboTextTimer = 0.0;

var maxLivesLocal = 3;
var lives = 3;
var gameOver = false;

var gameStarted = false;

// fruitKey -> { full, left, right }
var fruitAtlas = {};
var fruitKeys = [];

// --- debug helpers ---
var _dbgLast = {}; // channel -> lastTime

function _dbgAllowed(channel) {
    if (!script.debugThrottle) { return true; }
    var now = getTime();
    var step = Math.max(0.02, script.debugPrintEverySec);
    var last = _dbgLast[channel];
    if (last === undefined || (now - last) >= step) {
        _dbgLast[channel] = now;
        return true;
    }
    return false;
}

function dbgStart(msg) {
    if (script.debugPrints && script.debugStartGate && _dbgAllowed("start")) {
        print("[START] " + msg);
    }
}
function dbgCuts(msg) {
    if (script.debugPrints && script.debugCuts && _dbgAllowed("cuts")) {
        print("[CUT] " + msg);
    }
}
function dbgSpawns(msg) {
    if (script.debugPrints && script.debugSpawns && _dbgAllowed("spawns")) {
        print("[SPAWN] " + msg);
    }
}
function dbgMiss(msg) {
    if (script.debugPrints && script.debugMisses && _dbgAllowed("miss")) {
        print("[MISS] " + msg);
    }
}
function dbgLives(msg) {
    if (script.debugPrints && script.debugLives && _dbgAllowed("lives")) {
        print("[LIVES] " + msg);
    }
}

function log(s) { if (script.debugPrints) { print(s); } }
function rand(a, b) { return a + (b - a) * Math.random(); }
function clamp01(v) { return Math.max(0.0, Math.min(1.0, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

function endsWith(str, suffix) {
    if (!str || !suffix) { return false; }
    if (str.length < suffix.length) { return false; }
    return str.substr(str.length - suffix.length) === suffix;
}

function stripSuffix(name, suffix) {
    return name.substr(0, name.length - suffix.length);
}

function findFirstComponentInHierarchy(rootSO, componentTypeName) {
    if (!rootSO) { return null; }
    var c = rootSO.getComponent(componentTypeName);
    if (c) { return c; }
    var count = rootSO.getChildrenCount();
    for (var i = 0; i < count; i++) {
        var child = rootSO.getChild(i);
        var found = findFirstComponentInHierarchy(child, componentTypeName);
        if (found) { return found; }
    }
    return null;
}

function getSpawnParentSO() {
    if (!script.spawnRegionObject) {
        print("FruitSpawner2D: spawnRegionObject not assigned (drag Game2D > Screen Transform object here).");
        return null;
    }
    var regionST = script.spawnRegionObject.getComponent("Component.ScreenTransform");
    if (!regionST) {
        print("FruitSpawner2D: spawnRegionObject has NO ScreenTransform. Pick the TOP-LEVEL 'Screen Transform' under Game2D.");
        return null;
    }
    return script.spawnRegionObject;
}

function setScreenPos(tr, screenPos01) {
    var parentPoint = tr.screenPointToParentPoint(screenPos01);
    tr.anchors.setCenter(parentPoint);
}

function destroyEntry(arr, i) {
    var e = arr[i];
    if (e && e.so) { e.so.destroy(); }
    arr.splice(i, 1);
}

function clearAll(arr) {
    for (var i = arr.length - 1; i >= 0; i--) {
        if (arr[i] && arr[i].so) { arr[i].so.destroy(); }
    }
    arr.length = 0;
}

// IMPORTANT: avoid shared-material texture override
function ensureUniqueMaterial(img) {
    if (!img) { return; }
    if (img.mainMaterial && img.mainMaterial.clone) {
        img.mainMaterial = img.mainMaterial.clone();
    }
}

function setImageTexture(img, tex) {
    if (!img || !tex) { return; }

    ensureUniqueMaterial(img);

    img.mainPass.baseTex = tex;
    if (img.mainPass.baseColorTex !== undefined) {
        img.mainPass.baseColorTex = tex;
    }
}

function buildFruitAtlas() {
    fruitAtlas = {};
    fruitKeys = [];

    var list = script.allFruitTextures || [];
    if (list.length === 0) {
        print("FruitSpawner2D: allFruitTextures is empty. Add textures named *_full/_left/_right.");
        return;
    }

    for (var i = 0; i < list.length; i++) {
        var tex = list[i];
        if (!tex || !tex.name) { continue; }

        var name = tex.name;
        var key = null;
        var kind = null;

        if (endsWith(name, "_full")) { key = stripSuffix(name, "_full"); kind = "full"; }
        else if (endsWith(name, "_left")) { key = stripSuffix(name, "_left"); kind = "left"; }
        else if (endsWith(name, "_right")) { key = stripSuffix(name, "_right"); kind = "right"; }
        else { continue; }

        if (!fruitAtlas[key]) { fruitAtlas[key] = { full: null, left: null, right: null }; }
        fruitAtlas[key][kind] = tex;
    }

    for (var k in fruitAtlas) {
        var e = fruitAtlas[k];
        if (e && e.full && e.left && e.right) {
            fruitKeys.push(k);
        }
    }

    if (fruitKeys.length === 0) {
        print("FruitSpawner2D: No COMPLETE fruit sets found. Need <type>_full, <type>_left, <type>_right.");
    } else {
        dbgSpawns("Fruit sets: " + fruitKeys.join(", "));
    }
}

function pickRandomFruitKey() {
    if (fruitKeys.length === 0) { return null; }
    return fruitKeys[Math.floor(Math.random() * fruitKeys.length)];
}

// -------------------- UI VISIBILITY --------------------

function setSOVisible(so, visible) {
    if (!so) { return; }
    so.enabled = visible;
}

function setGameplayUIVisible(visible) {
    setSOVisible(script.scoreUIRoot, visible);
    setSOVisible(script.livesUIRoot, visible);
}

// -------------------- LIVES (CROSSES SHOW LOST LIVES) --------------------

function updateLivesUI() {
    var lost = maxLivesLocal - lives;
    if (lost < 0) { lost = 0; }
    if (lost > 3) { lost = 3; }

    setSOVisible(script.life1, lost >= 1);
    setSOVisible(script.life2, lost >= 2);
    setSOVisible(script.life3, lost >= 3);

    dbgLives("lives=" + lives + " lost=" + lost);
}

function loseLife() {
    if (gameOver) { return; }
    if (!gameStarted) { return; } // no lives lost before start

    lives -= 1;
    if (lives < 0) { lives = 0; }

    dbgLives("LOSE LIFE -> lives now " + lives);
    updateLivesUI();

    if (lives <= 0) {
        gameOver = true;
        dbgLives("GAME OVER");
        if (script.comboText) {
            script.comboText.text = "GAME OVER";
        }
    }
}

// -------------------- Nose tracking --------------------

function onLandmarksUpdated(landmarks) {
    if (!landmarks) { return; }
    var idx = script.landmarkIndex;
    if (idx < 0 || idx >= landmarks.length) { return; }

    var p = landmarks[idx];
    p = new vec2(clamp01(p.x), clamp01(p.y));

    if (!hasNose) {
        hasNose = true;
        nosePos = p;
        nosePosSmoothed = p;
        prevNosePos = p;
        dbgStart("Nose acquired at " + p.x.toFixed(3) + ", " + p.y.toFixed(3));
        return;
    }

    var s = Math.max(0.0, Math.min(1.0, script.noseSmooth));
    var t = 1.0 - s;

    nosePosSmoothed = new vec2(
        lerp(nosePosSmoothed.x, p.x, t),
        lerp(nosePosSmoothed.y, p.y, t)
    );
    nosePos = nosePosSmoothed;
}

// -------------------- START GATE (SWIPE THROUGH APPLE) --------------------

function v2sub(a, b) { return new vec2(a.x - b.x, a.y - b.y); }
function v2dot(a, b) { return a.x * b.x + a.y * b.y; }
function v2len2(a) { return a.x * a.x + a.y * a.y; }
function v2dist2(a, b) { var dx = a.x - b.x; var dy = a.y - b.y; return dx * dx + dy * dy; }
function v2dist(a, b) { return Math.sqrt(v2dist2(a, b)); }

function segmentIntersectsCircle(a, b, c, r) {
    var ab = v2sub(b, a);
    var ab2 = v2len2(ab);
    if (ab2 < 0.0000001) {
        return v2dist2(a, c) <= (r * r);
    }

    var ac = v2sub(c, a);
    var t = v2dot(ac, ab) / ab2;
    if (t < 0.0) t = 0.0;
    if (t > 1.0) t = 1.0;

    var closest = new vec2(a.x + ab.x * t, a.y + ab.y * t);
    return v2dist2(closest, c) <= (r * r);
}

function getAppleCenterAndRadius(outObj) {
    if (!script.startAppleTransform) { return false; }

    var center = script.startAppleTransform.localPointToScreenPoint(new vec2(0, 0));

    var left = script.startAppleTransform.localPointToScreenPoint(new vec2(-1, 0));
    var right = script.startAppleTransform.localPointToScreenPoint(new vec2(1, 0));
    var top = script.startAppleTransform.localPointToScreenPoint(new vec2(0, 1));
    var bottom = script.startAppleTransform.localPointToScreenPoint(new vec2(0, -1));

    var halfW = 0.5 * v2dist(left, right);
    var halfH = 0.5 * v2dist(top, bottom);

    var baseR = Math.max(halfW, halfH);
    var scale = Math.max(0.1, Math.min(1.0, script.startAppleHitScale));
    var r = baseR * scale;

    outObj.center = center;
    outObj.r = r;

    return true;
}

function startGame() {
    gameStarted = true;
    gameOver = false;

    dbgStart("START GAME TRIGGERED");

    setSOVisible(script.startUI, false);
    setGameplayUIVisible(true);

    score = 0;
    lastCutTime = -999.0;
    comboCount = 0;
    comboTextTimer = 0.0;

    lives = maxLivesLocal;
    updateLivesUI();

    clearAll(fruits);
    clearAll(halves);

    timer = 0.0;
    spawnRandomFruit();

    updateUI();
}

function tryStartGate() {
    if (gameStarted) { return; }
    if (!hasNose) { return; }
    if (!script.startUI || !script.startUI.enabled) { return; }
    if (!script.startAppleTransform) { return; }

    if (!prevNosePos) { prevNosePos = nosePos; return; }

    var a = prevNosePos;
    var b = nosePos;

    var dist = v2dist(a, b);
    var minD = Math.max(0.001, script.startSwipeMinDist);

    dbgStart("swipeDist=" + dist.toFixed(4) + " (min " + minD.toFixed(4) + ")");

    if (dist < minD) { return; }

    var apple = { center: new vec2(0.5, 0.5), r: 0.1 };
    if (!getAppleCenterAndRadius(apple)) { return; }

    var shuriken = { center: nosePos, r: 0.03 };
    if (!getShurikenCenterAndRadius(shuriken)) { return; }

    // Collision is based on circle edges, not centers:
    // shuriken-center path vs apple-center, using expanded radius
    var combinedR = apple.r + shuriken.r;

    // Minimum distance from shuriken center path to apple center
    var minCenterDist = pointSegmentDistance(a, b, apple.center);

    // Distance between circle edges:
    // > 0  => gap
    // = 0  => exact touch
    // < 0  => overlap
    var edgeGap = minCenterDist - combinedR;

    // Also useful to see current-frame center-to-center gap
    var currentCenterDist = v2dist(b, apple.center);
    var currentEdgeGap = currentCenterDist - combinedR;

    dbgStart(
        "apple center=" + apple.center.x.toFixed(3) + "," + apple.center.y.toFixed(3) +
        " appleR=" + apple.r.toFixed(4) +
        " shurikenR=" + shuriken.r.toFixed(4) +
        " combinedR=" + combinedR.toFixed(4)
    );

    dbgStart(
        "minCenterDist=" + minCenterDist.toFixed(4) +
        " edgeGap=" + edgeGap.toFixed(4) +
        " currentEdgeGap=" + currentEdgeGap.toFixed(4)
    );

    var hit = edgeGap <= 0.0;
    dbgStart("segmentHit=" + hit);

    if (hit) {
        startGame();
    }
}

// -------------------- SPAWN / CUT / MOTION --------------------

function instantiateWithScreenTransform(prefab) {
    var parentSO = getSpawnParentSO();
    if (!parentSO) { return null; }

    var so = prefab.instantiate(parentSO);

    var tr = findFirstComponentInHierarchy(so, "Component.ScreenTransform");
    if (!tr) { so.destroy(); return null; }

    var img = findFirstComponentInHierarchy(so, "Component.Image");
    if (img) {
        img.enabled = true;
        ensureUniqueMaterial(img);
    }

    return { so: so, tr: tr, img: img };
}

function spawnFruitAt(pos01, vel, spawnTag) {
    if (!script.fruitPrefab) { print("FruitSpawner2D: fruitPrefab not assigned"); return; }

    var key = pickRandomFruitKey();
    if (!key) { return; }

    var inst = instantiateWithScreenTransform(script.fruitPrefab);
    if (!inst) { print("FruitSpawner2D: fruitPrefab must contain a Screen Image"); return; }

    setImageTexture(inst.img, fruitAtlas[key].full);

    fruits.push({ so: inst.so, tr: inst.tr, img: inst.img, pos: pos01, vel: vel, age: 0.0, fruitKey: key });
    setScreenPos(inst.tr, pos01);

    dbgSpawns(
        (spawnTag ? (spawnTag + " ") : "") +
        "key=" + key +
        " pos=" + pos01.x.toFixed(2) + "," + pos01.y.toFixed(2) +
        " vel=" + vel.x.toFixed(2) + "," + vel.y.toFixed(2)
    );
}

function spawnHalfAt(pos01, vel, tex) {
    if (!script.halfFruitPrefab) { print("FruitSpawner2D: halfFruitPrefab not assigned"); return; }

    var inst = instantiateWithScreenTransform(script.halfFruitPrefab);
    if (!inst) { print("FruitSpawner2D: halfFruitPrefab must contain a Screen Image"); return; }

    setImageTexture(inst.img, tex);

    halves.push({ so: inst.so, tr: inst.tr, img: inst.img, pos: pos01, vel: vel, age: 0.0 });
    setScreenPos(inst.tr, pos01);
}

function pickBottomSpawnX() {
    var minX = script.minSpawnX;
    var maxX = script.maxSpawnX;

    var a0 = Math.min(script.avoidCenterMinX, script.avoidCenterMaxX);
    var a1 = Math.max(script.avoidCenterMinX, script.avoidCenterMaxX);

    var intersects = !(a1 <= minX || a0 >= maxX);

    for (var tries = 0; tries < 12; tries++) {
        var x = rand(minX, maxX);
        if (!intersects) { return x; }
        if (x < a0 || x > a1) { return x; }
    }

    var leftSpan = Math.max(0.0, a0 - minX);
    var rightSpan = Math.max(0.0, maxX - a1);
    if (rightSpan >= leftSpan) return rand(a1, maxX);
    return rand(minX, a0);
}

function spawnBottomFruit() {
    var x = pickBottomSpawnX();
    var pos = new vec2(x, script.spawnY);
    var vel = new vec2(rand(script.minVx, script.maxVx), script.initialVy);
    spawnFruitAt(pos, vel, "BOTTOM");
}

function spawnSideFruit() {
    var fromLeft = (Math.random() < 0.5);

    var y0 = Math.min(script.sideMinY, script.sideMaxY);
    var y1 = Math.max(script.sideMinY, script.sideMaxY);
    var y = rand(y0, y1);

    var x = fromLeft ? (-Math.abs(script.sideStartOffset)) : (1.0 + Math.abs(script.sideStartOffset));
    var vxMag = rand(Math.min(script.sideMinVx, script.sideMaxVx), Math.max(script.sideMinVx, script.sideMaxVx));
    var vx = fromLeft ? vxMag : -vxMag;

    var vy = rand(Math.min(script.sideMinVy, script.sideMaxVy), Math.max(script.sideMinVy, script.sideMaxVy));

    spawnFruitAt(new vec2(x, y), new vec2(vx, vy), fromLeft ? "SIDE L->R" : "SIDE R->L");
}

function spawnRandomFruit() {
    if (!gameStarted) { return; }
    if (gameOver) { return; }

    if (script.enableSideLaunch && Math.random() < script.sideLaunchChance) {
        spawnSideFruit();
    } else {
        spawnBottomFruit();
    }
}

// UI
function updateUI() {
    if (script.scoreText) { script.scoreText.text = "" + score; }
    if (script.comboText) {
        if (gameOver) { return; }
        if (comboTextTimer > 0.0 && comboCount > 1) script.comboText.text = comboCount + "x COMBO!";
        else script.comboText.text = "";
    }
}

function registerCut() {
    var now = getTime();
    if ((now - lastCutTime) <= script.comboWindow) comboCount += 1;
    else comboCount = 1;

    lastCutTime = now;
    score += 1;

    comboTextTimer = script.comboShowTime;
    updateUI();
}

function cutFruit(i, distToNose) {
    var f = fruits[i];
    if (!f) { return; }

    dbgCuts(
        "CUT ENTER key=" + f.fruitKey +
        " dist=" + (distToNose !== undefined ? distToNose.toFixed(4) : "n/a") +
        " pos=" + f.pos.x.toFixed(3) + "," + f.pos.y.toFixed(3) +
        " nose=" + nosePos.x.toFixed(3) + "," + nosePos.y.toFixed(3)
    );

    var entry = fruitAtlas[f.fruitKey];
    if (entry) {
        spawnHalfAt(f.pos, new vec2(-Math.abs(script.halfKickX), script.halfKickY), entry.left);
        spawnHalfAt(f.pos, new vec2( Math.abs(script.halfKickX), script.halfKickY), entry.right);
    }

    destroyEntry(fruits, i);
    registerCut();
}

function tryCutFruits() {
    if (!gameStarted) { return; }
    if (!hasNose) { return; }
    if (gameOver) { return; }

    var r = Math.max(0.001, script.cutRadius);
    var r2 = r * r;

    for (var i = fruits.length - 1; i >= 0; i--) {
        var f = fruits[i];
        var dx = f.pos.x - nosePos.x;
        var dy = f.pos.y - nosePos.y;
        var d2 = (dx * dx + dy * dy);
        if (d2 <= r2) {
            var d = Math.sqrt(d2);
            cutFruit(i, d);
        }
    }
}

function isOutOfBounds(pos) {
    return (
        (pos.y > 1.55) ||
        (pos.y < -0.85) ||
        (pos.x < -0.55) ||
        (pos.x > 1.55)
    );
}

function updateFruits(dt) {
    for (var i = fruits.length - 1; i >= 0; i--) {
        var e = fruits[i];
        e.age += dt;

        e.vel.y += script.gravity * dt;
        e.pos = new vec2(e.pos.x + e.vel.x * dt, e.pos.y + e.vel.y * dt);

        var safe = new vec2(
            Math.max(-0.25, Math.min(1.25, e.pos.x)),
            Math.max(-0.25, Math.min(1.25, e.pos.y))
        );
        setScreenPos(e.tr, safe);

        var out = isOutOfBounds(e.pos);
        var timedOut = (e.age > script.maxAge);

        if (out || timedOut) {
            if (out) {
                dbgMiss("OUT key=" + e.fruitKey + " pos=" + e.pos.x.toFixed(2) + "," + e.pos.y.toFixed(2) + " age=" + e.age.toFixed(2));
            } else if (timedOut) {
                dbgMiss("TIMEOUT key=" + e.fruitKey + " pos=" + e.pos.x.toFixed(2) + "," + e.pos.y.toFixed(2) + " age=" + e.age.toFixed(2));
            }

            if (out || (timedOut && script.loseLifeOnTimeout)) {
                loseLife();
            }

            destroyEntry(fruits, i);
        }
    }
}

function updateHalves(dt) {
    for (var i = halves.length - 1; i >= 0; i--) {
        var e = halves[i];
        e.age += dt;

        e.vel.y += script.gravity * dt;
        e.pos = new vec2(e.pos.x + e.vel.x * dt, e.pos.y + e.vel.y * dt);

        var safe = new vec2(
            Math.max(-0.25, Math.min(1.25, e.pos.x)),
            Math.max(-0.25, Math.min(1.25, e.pos.y))
        );
        setScreenPos(e.tr, safe);

        var out = isOutOfBounds(e.pos) || (e.age > script.halfMaxAge);
        if (out) destroyEntry(halves, i);
    }
}

function pointSegmentDistance(a, b, p) {
    var ab = v2sub(b, a);
    var ab2 = v2len2(ab);

    if (ab2 < 0.0000001) {
        return v2dist(a, p);
    }

    var ap = v2sub(p, a);
    var t = v2dot(ap, ab) / ab2;
    if (t < 0.0) t = 0.0;
    if (t > 1.0) t = 1.0;

    var closest = new vec2(a.x + ab.x * t, a.y + ab.y * t);
    return v2dist(closest, p);
}

function getScreenTransformCenterAndRadius(st, hitScale, outObj) {
    if (!st) { return false; }

    var center = st.localPointToScreenPoint(new vec2(0, 0));

    var left = st.localPointToScreenPoint(new vec2(-1, 0));
    var right = st.localPointToScreenPoint(new vec2(1, 0));
    var top = st.localPointToScreenPoint(new vec2(0, 1));
    var bottom = st.localPointToScreenPoint(new vec2(0, -1));

    var halfW = 0.5 * v2dist(left, right);
    var halfH = 0.5 * v2dist(top, bottom);

    var baseR = Math.max(halfW, halfH);
    var scale = Math.max(0.1, Math.min(1.0, hitScale));
    var r = baseR * scale;

    outObj.center = center;
    outObj.r = r;
    return true;
}

function getAppleCenterAndRadius(outObj) {
    return getScreenTransformCenterAndRadius(
        script.startAppleTransform,
        script.startAppleHitScale,
        outObj
    );
}

function getShurikenCenterAndRadius(outObj) {
    if (script.shurikenTransform) {
        return getScreenTransformCenterAndRadius(
            script.shurikenTransform,
            script.shurikenHitScale,
            outObj
        );
    }

    outObj.center = nosePos;
    outObj.r = Math.max(0.001, script.shurikenRadiusFallback);
    return true;
}

function onUpdate() {
    var dt = getDeltaTime();

    if (hasNose) {
        if (!prevNosePos) prevNosePos = nosePos;
    }

    // Start gate (before gameplay)
    if (!gameStarted) {
        tryStartGate();
        prevNosePos = nosePos;
        return;
    }

    // Gameplay
    timer += dt;
    if (!gameOver && timer >= script.spawnInterval) {
        timer = 0.0;
        spawnRandomFruit();
    }

    updateFruits(dt);
    tryCutFruits();
    updateHalves(dt);

    if (comboTextTimer > 0.0 && !gameOver) {
        comboTextTimer -= dt;
        if (comboTextTimer < 0.0) comboTextTimer = 0.0;
        updateUI();
    }

    prevNosePos = nosePos;
}

function init() {
    buildFruitAtlas();

    // Lives setup
    maxLivesLocal = Math.max(0, Math.min(3, script.maxLives || 3));
    lives = maxLivesLocal;
    updateLivesUI();

    // Start state
    gameStarted = false;
    gameOver = false;

    // Start UI visible, gameplay UI hidden
    setSOVisible(script.startUI, true);
    setGameplayUIVisible(false);

    // Reset texts
    score = 0;
    comboCount = 0;
    comboTextTimer = 0.0;
    if (script.comboText) script.comboText.text = "";
    updateUI();

    if (!script.headBinding) {
        print("FruitSpawner2D: headBinding not assigned.");
    } else {
        script.headBinding.onLandmarksUpdate.add(onLandmarksUpdated);
    }

    script.createEvent("UpdateEvent").bind(onUpdate);

    dbgStart("Init complete. Waiting for swipe through StartApple...");
}

init();