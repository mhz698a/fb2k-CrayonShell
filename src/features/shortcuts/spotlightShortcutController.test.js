import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createSpotlightShortcutController,
    SPOTLIGHT_HOTKEY,
    PLAYLIST_RENAME_HOTKEY,
    RESERVED_HOTKEYS,
    SPOTLIGHT_HOTKEY_ACTION
} from './spotlightShortcutController.js';

function createEventTarget() {
    const listeners = new Map();
    return {
        addEventListener(type, handler, options) {
            listeners.set(type, { handler, options });
        },
        removeEventListener(type) {
            listeners.delete(type);
        },
        dispatch(type, event = {}) {
            const entry = listeners.get(type);
            entry?.handler(event);
            return entry;
        }
    };
}
function createSdk() {
    const listeners = new Map();
    const calls = { register: [], unregister: [], reserved: [] };
    return {
        calls,
        on(name, handler) {
            listeners.set(name, handler);
            return () => listeners.delete(name);
        },
        emit(name, payload) {
            listeners.get(name)?.(payload);
        },
        keyboard: {
            async registerHotkey(key, action) {
                calls.register.push({ key, action });
                return { success: true, id: 41 };
            },
            async unregisterHotkey(options) {
                calls.unregister.push(options);
                return { success: true };
            },
            async setReservedKeys(keys) {
                calls.reserved.push(keys);
                return { success: true };
            }
        }
    };
}
test('native Ctrl+P registers when the host window activates without WebView focus', async () => {
    const target = createEventTarget();
    const sdk = createSdk();
    let opened = 0;
    const controller = createSpotlightShortcutController({
        getSdk: () => sdk,
        onOpen: () => { opened += 1; },
        windowRef: target,
        documentRef: { hasFocus: () => false },
        logger: { warn() {} }
    });
    controller.start();
    sdk.emit('window:activated', { active: true });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(sdk.calls.register, [{
        key: SPOTLIGHT_HOTKEY,
        action: SPOTLIGHT_HOTKEY_ACTION
    }]);
    target.dispatch('blur');
    assert.equal(sdk.calls.unregister.length, 0);
    sdk.emit('keyboard:hotkey', { id: 41, key: SPOTLIGHT_HOTKEY, action: SPOTLIGHT_HOTKEY_ACTION });
    assert.equal(opened, 1);
    sdk.emit('window:activated', { active: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(sdk.calls.unregister, [{ id: 41 }]);
    controller.stop();
});
test('main-window restored/active state registers the native shortcut', async () => {
    const target = createEventTarget();
    const sdk = createSdk();
    const controller = createSpotlightShortcutController({
        getSdk: () => sdk, onOpen() {}, windowRef: target,
        documentRef: { hasFocus: () => false }, logger: { warn() {} }
    });
    controller.start();
    sdk.emit('window:stateChanged', { windowId: 'main', isActive: true, isMinimized: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sdk.calls.register.length, 1);
    controller.stop();
});
test('local keydown fallback prevents the browser print shortcut', () => {
    const target = createEventTarget();
    let opened = 0;
    const controller = createSpotlightShortcutController({
        getSdk: () => { throw new Error('SDK unavailable'); },
        onOpen: () => { opened += 1; },
        windowRef: target,
        documentRef: { hasFocus: () => false },
        logger: { warn() {} }
    });
    controller.start();
    let prevented = false;
    const keydown = target.dispatch('keydown', {
        key: 'p', ctrlKey: true, metaKey: false, altKey: false,
        defaultPrevented: false, preventDefault() { prevented = true; }
    });
    assert.equal(keydown.options, true);
    assert.equal(prevented, true);
    assert.equal(opened, 1);
    controller.stop();
});
test('reserved keys are released and native listeners detached on stop', async () => {
    const target = createEventTarget();
    const sdk = createSdk();
    const controller = createSpotlightShortcutController({
        getSdk: () => sdk, onOpen() {}, windowRef: target,
        documentRef: { hasFocus: () => true }, logger: { warn() {} }
    });
    controller.start();
    await new Promise((resolve) => setImmediate(resolve));
    controller.stop();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(sdk.calls.reserved, [[SPOTLIGHT_HOTKEY, PLAYLIST_RENAME_HOTKEY], []]);
    assert.deepEqual(RESERVED_HOTKEYS, ['Ctrl+P', 'F2']);
    assert.equal(target.dispatch('keydown', { key: 'p', ctrlKey: true, preventDefault() {} }), undefined);
});


test('a pending native registration is released if the controller stops before the host responds', async () => {
    const target = createEventTarget();
    const sdk = createSdk();
    let finishRegistration;
    sdk.keyboard.registerHotkey = (key, action) => {
        sdk.calls.register.push({ key, action });
        return new Promise((resolve) => { finishRegistration = resolve; });
    };
    const controller = createSpotlightShortcutController({
        getSdk: () => sdk,
        onOpen() {},
        windowRef: target,
        documentRef: { hasFocus: () => true },
        logger: { warn() {} }
    });

    controller.start();
    controller.stop();
    finishRegistration({ success: true, id: 72 });
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(sdk.calls.unregister, [{ id: 72 }]);
});

test('F2 is reserved for the focused playlist while Ctrl+P remains reserved for Spotlight', () => {
    assert.equal(PLAYLIST_RENAME_HOTKEY, 'F2');
    assert.deepEqual(RESERVED_HOTKEYS, [SPOTLIGHT_HOTKEY, PLAYLIST_RENAME_HOTKEY]);
});
