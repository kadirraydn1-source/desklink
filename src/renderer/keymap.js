// Maps browser KeyboardEvent.code to Windows Virtual-Key (VK) codes
window.mapKeyToWinVK = function mapKeyToWinVK(e) {
  const code = e.code;

  // Extended keys (arrows, navigation, right ctrl/alt, etc.)
  const extended = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
    'ControlRight', 'AltRight', 'MetaLeft', 'MetaRight', 'NumpadEnter'
  ]);

  const map = {
    Backspace: 0x08,
    Tab: 0x09,
    Enter: 0x0d,
    NumpadEnter: 0x0d,
    ShiftLeft: 0x10,
    ShiftRight: 0x10,
    ControlLeft: 0x11,
    ControlRight: 0x11,
    AltLeft: 0x12,
    AltRight: 0x12,
    Pause: 0x13,
    CapsLock: 0x14,
    Escape: 0x1b,
    Space: 0x20,
    PageUp: 0x21,
    PageDown: 0x22,
    End: 0x23,
    Home: 0x24,
    ArrowLeft: 0x25,
    ArrowUp: 0x26,
    ArrowRight: 0x27,
    ArrowDown: 0x28,
    PrintScreen: 0x2c,
    Insert: 0x2d,
    Delete: 0x2e,
    MetaLeft: 0x5b,
    MetaRight: 0x5c,
    Semicolon: 0xba,
    Equal: 0xbb,
    Comma: 0xbc,
    Minus: 0xbd,
    Period: 0xbe,
    Slash: 0xbf,
    Backquote: 0xc0,
    BracketLeft: 0xdb,
    Backslash: 0xdc,
    BracketRight: 0xdd,
    Quote: 0xde
  };

  if (map[code] !== undefined) {
    return { vk: map[code], ext: extended.has(code) };
  }

  // Letters KeyA..KeyZ
  if (code.startsWith('Key') && code.length === 4) {
    return { vk: code.charCodeAt(3), ext: false };
  }

  // Digits Digit0..Digit9
  if (code.startsWith('Digit') && code.length === 6) {
    return { vk: code.charCodeAt(5), ext: false };
  }

  // Function keys F1..F12
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    const num = parseInt(code.slice(1), 10);
    return { vk: 0x6f + num, ext: false };
  }

  // Fallback to keyCode
  if (e.keyCode && e.keyCode > 0 && e.keyCode < 255) {
    return { vk: e.keyCode, ext: extended.has(code) };
  }

  return null;
};
