import Carbon
import AppKit
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

// Register only the three assigned shortcuts. No keyboard monitoring.
let shortcuts = ["Z", "A", "Y"]
let signature: UInt32 = 0x4B49434B // KICK
var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
let target = GetApplicationEventTarget()
let result = InstallEventHandler(target, { _, event, _ in
    var key = EventHotKeyID()
    let status = GetEventParameter(event, EventParamName(kEventParamDirectObject),
        EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &key)
    guard status == noErr, key.signature == signature, Int(key.id) < shortcuts.count else { return OSStatus(eventNotHandledErr) }
    print(shortcuts[Int(key.id)])
    fflush(stdout)
    return noErr
}, 1, &type, nil, nil)
guard result == noErr else { exit(1) }

// Let a focused trainer receive the physical Z chord directly. A forwarded
// network message cannot supply browser user activation for fullscreen.
var zenKey: EventHotKeyRef?
func register(_ code: Int, _ index: UInt32) -> EventHotKeyRef? {
    var ref: EventHotKeyRef?
    let id = EventHotKeyID(signature: signature, id: index)
    guard RegisterEventHotKey(UInt32(code), UInt32(controlKey | optionKey | shiftKey),
                              id, target, 0, &ref) == noErr else { exit(1) }
    return ref
}
zenKey = register(kVK_ANSI_Z, 0)
_ = register(kVK_ANSI_A, 1)
_ = register(kVK_ANSI_Y, 2)

DispatchQueue.global().async {
    while let command = readLine() {
        DispatchQueue.main.async {
            if command == "foreground", let key = zenKey {
                if UnregisterEventHotKey(key) == noErr { zenKey = nil }
            } else if command == "background", zenKey == nil {
                zenKey = register(kVK_ANSI_Z, 0)
            }
        }
    }
    exit(0)
}
print("ready")
fflush(stdout)
app.run()
