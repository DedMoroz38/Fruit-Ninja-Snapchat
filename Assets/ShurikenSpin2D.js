// ShurikenSpin2D.js
// Spins a 2D Screen Image (shuriken) by rotating its ScreenTransform around Z.
// IMPORTANT: ScreenTransform.rotation is a quat (not vec3), so we use quat.fromEulerAngles.
//
// Attach this script to ShurikenVisual (recommended).
// Leave Target Transform empty to auto-use this object's ScreenTransform.
//
// @input Component.ScreenTransform targetTransform
// @input float speedDegPerSec = 720.0
// @input bool clockwise = true
// @input bool debugPrint = false

var tr = script.targetTransform;

var DEG_TO_RAD = 0.017453292519943295;

var angleDeg = 0.0;
var baseRot = null;

function getScreenTransformOnThisObject() {
    var so = script.getSceneObject();
    if (!so) { return null; }
    return so.getComponent("Component.ScreenTransform");
}

function wrap360(a) {
    a = a % 360.0;
    if (a < 0.0) { a += 360.0; }
    return a;
}

function onUpdate() {
    if (!tr) { tr = getScreenTransformOnThisObject(); }
    if (!tr) { return; }

    if (baseRot === null) {
        // Store initial rotation once (quat)
        baseRot = tr.rotation;
    }

    var dt = getDeltaTime();
    var dir = script.clockwise ? -1.0 : 1.0;

    angleDeg = wrap360(angleDeg + dir * script.speedDegPerSec * dt);

    // Build spin quaternion (radians)
    var spin = quat.fromEulerAngles(0.0, 0.0, angleDeg * DEG_TO_RAD);

    // Apply spin on top of base rotation
    // (quat multiplication order matters; this keeps your base rotation and spins around Z)
    tr.rotation = baseRot.multiply(spin);

    if (script.debugPrint) {
        if (Math.floor(getTime() * 4) !== Math.floor((getTime() - dt) * 4)) {
            print("Spin angleDeg: " + angleDeg.toFixed(1));
        }
    }
}

script.createEvent("UpdateEvent").bind(onUpdate);