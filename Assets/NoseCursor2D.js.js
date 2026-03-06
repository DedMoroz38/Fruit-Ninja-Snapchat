// NoseCursor2D.js
// Moves a ScreenTransform (NoseCursor) to follow a face landmark in screen space.
//
// @input Component.Head headBinding
// @input Component.ScreenTransform cursorTransform
// @input int landmarkIndex = 30
// @input float smooth = 0.2

var has = false;
var pos = new vec2(0.5, 0.5);

function clamp01(v) { return Math.max(0.0, Math.min(1.0, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

function setCursor(p01) {
    if (!script.cursorTransform) { return; }
    var parentPoint = script.cursorTransform.screenPointToParentPoint(p01);
    script.cursorTransform.anchors.setCenter(parentPoint);
}

function onLandmarksUpdated(landmarks) {
    if (!landmarks) { return; }
    var idx = script.landmarkIndex;
    if (idx < 0 || idx >= landmarks.length) { return; }

    var p = landmarks[idx];
    p = new vec2(clamp01(p.x), clamp01(p.y));

    if (!has) {
        has = true;
        pos = p;
        setCursor(pos);
        return;
    }

    var s = Math.max(0.0, Math.min(1.0, script.smooth));
    var t = 1.0 - s;

    pos = new vec2(
        lerp(pos.x, p.x, t),
        lerp(pos.y, p.y, t)
    );

    setCursor(pos);
}

function init() {
    if (!script.headBinding) {
        print("NoseCursor2D: headBinding not assigned");
        return;
    }
    if (!script.cursorTransform) {
        print("NoseCursor2D: cursorTransform not assigned");
        return;
    }

    script.headBinding.onLandmarksUpdate.add(onLandmarksUpdated);
}

init();