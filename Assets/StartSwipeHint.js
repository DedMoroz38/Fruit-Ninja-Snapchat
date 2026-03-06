// StartSwipeHint.js
// Diagonal "slice the apple" hint made of one moving head dot + fading trail dots.
// This runs only while StartUI is visible. Once your game starts and StartUI is hidden,
// the hint disappears automatically.

// @input SceneObject startUI
// @input Component.ScreenTransform startAppleTransform

// Head dot (your existing SwipeHintLine object)
// @input SceneObject swipeHead

// Duplicate the same white-dot image 4-7 times and assign here
/// @input SceneObject[] trailDots

// Timing
/// @input float cycleDuration = 0.85   // time of visible swipe
/// @input float pauseDuration = 0.35   // pause before repeating

// Path tuning
/// @input float pathExtraRadius = 0.35 // swipe extends this much beyond apple radius
/// @input float diagonalDirX = 1.0     // top-left -> bottom-right
/// @input float diagonalDirY = 1.0

// Alpha tuning
/// @input float headAlpha = 1.0
/// @input float trailAlpha = 0.65
/// @input float trailStep = 0.085      // spacing between trail dots along the path

// Debug
/// @input bool debug = false

var head = null;
var trails = [];
var timer = 0.0;

function log(msg) {
    if (script.debug) {
        print("[StartSwipeHint] " + msg);
    }
}

function clamp01(v) {
    return Math.max(0.0, Math.min(1.0, v));
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function lerpVec2(a, b, t) {
    return new vec2(
        lerp(a.x, b.x, t),
        lerp(a.y, b.y, t)
    );
}

function smooth01(t) {
    t = clamp01(t);
    return t * t * (3.0 - 2.0 * t);
}

function fadeEnvelope(t) {
    t = clamp01(t);

    // quick fade in + slightly longer fade out
    var fadeIn = clamp01(t / 0.18);
    var fadeOut = clamp01((1.0 - t) / 0.28);

    return fadeIn * fadeOut;
}

function v2dist(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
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

function ensureUniqueMaterial(img) {
    if (!img) { return; }
    if (img.mainMaterial && img.mainMaterial.clone) {
        img.mainMaterial = img.mainMaterial.clone();
    }
}

function setImageAlpha(img, a) {
    if (!img || !img.mainPass) { return; }

    a = clamp01(a);

    var c = img.mainPass.baseColor;
    if (c) {
        img.mainPass.baseColor = new vec4(c.x, c.y, c.z, a);
    }
}

function setSOVisible(so, visible) {
    if (!so) { return; }
    so.enabled = visible;
}

function buildDotRef(sceneObject) {
    if (!sceneObject) { return null; }

    var tr = findFirstComponentInHierarchy(sceneObject, "Component.ScreenTransform");
    var img = findFirstComponentInHierarchy(sceneObject, "Component.Image");

    if (!tr || !img) {
        log("Missing ScreenTransform or Image on " + sceneObject.name);
        return null;
    }

    ensureUniqueMaterial(img);

    return {
        so: sceneObject,
        tr: tr,
        img: img
    };
}

function setScreenPos(tr, screenPos01) {
    var parentPoint = tr.screenPointToParentPoint(screenPos01);
    tr.anchors.setCenter(parentPoint);
}

function hideAllDots() {
    if (head) {
        setSOVisible(head.so, false);
        setImageAlpha(head.img, 0.0);
    }

    for (var i = 0; i < trails.length; i++) {
        setSOVisible(trails[i].so, false);
        setImageAlpha(trails[i].img, 0.0);
    }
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

    outObj.center = center;
    outObj.r = Math.max(halfW, halfH);
    return true;
}

function getSwipePath(outObj) {
    var info = { center: new vec2(0.5, 0.5), r: 0.1 };
    if (!getAppleCenterAndRadius(info)) { return false; }

    var dx = script.diagonalDirX;
    var dy = script.diagonalDirY;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len < 0.0001) {
        dx = 1.0;
        dy = 1.0;
        len = Math.sqrt(2.0);
    }

    dx /= len;
    dy /= len;

    var reach = info.r * (0.5 + Math.max(0.0, script.pathExtraRadius));

    outObj.start = new vec2(
        info.center.x - dx * reach,
        info.center.y - dy * reach
    );

    outObj.end = new vec2(
        info.center.x + dx * reach,
        info.center.y + dy * reach
    );

    outObj.center = info.center;
    outObj.r = info.r;
    return true;
}

function setDotState(dot, pos, alpha) {
    if (!dot) { return; }

    if (alpha <= 0.001) {
        setSOVisible(dot.so, false);
        setImageAlpha(dot.img, 0.0);
        return;
    }

    setSOVisible(dot.so, true);
    setScreenPos(dot.tr, pos);
    setImageAlpha(dot.img, alpha);
}

function updateHint() {
    if (!script.startUI || !script.startUI.enabled) {
        hideAllDots();
        return;
    }

    var path = {
        start: new vec2(0.3, 0.3),
        end: new vec2(0.7, 0.7),
        center: new vec2(0.5, 0.5),
        r: 0.1
    };

    if (!getSwipePath(path)) {
        hideAllDots();
        return;
    }

    var visibleDuration = Math.max(0.05, script.cycleDuration);
    var pauseDuration = Math.max(0.0, script.pauseDuration);
    var loopDuration = visibleDuration + pauseDuration;

    timer += getDeltaTime();
    var phase = timer % loopDuration;

    if (phase > visibleDuration) {
        hideAllDots();
        return;
    }

    var p = phase / visibleDuration;

    // smooth forward motion
    var headT = smooth01(p);
    var headPos = lerpVec2(path.start, path.end, headT);
    var headA = script.headAlpha * fadeEnvelope(p);

    setDotState(head, headPos, headA);

    for (var i = 0; i < trails.length; i++) {
        var trailP = p - script.trailStep * (i + 1);

        if (trailP <= 0.0) {
            setDotState(trails[i], path.start, 0.0);
            continue;
        }

        var trailT = smooth01(trailP);
        var trailPos = lerpVec2(path.start, path.end, trailT);

        var strength = 1.0 - ((i + 1) / (trails.length + 1));
        var trailA = script.trailAlpha * strength * fadeEnvelope(trailP);

        setDotState(trails[i], trailPos, trailA);
    }
}

function init() {
    head = buildDotRef(script.swipeHead);

    trails = [];
    var list = script.trailDots || [];
    for (var i = 0; i < list.length; i++) {
        var ref = buildDotRef(list[i]);
        if (ref) {
            trails.push(ref);
        }
    }

    hideAllDots();

    script.createEvent("UpdateEvent").bind(updateHint);

    log("Initialized. trail count=" + trails.length);
}

init();