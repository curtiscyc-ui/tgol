// Render Finder's 600 x 340 point background at 1x and 2x using macOS fonts.
import AppKit

let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let ink = NSColor(srgbRed: 0.09, green: 0.13, blue: 0.24, alpha: 1)
let blue = NSColor(srgbRed: 0.16, green: 0.32, blue: 0.96, alpha: 1)

func label(_ text: String, y: CGFloat, font: NSFont, color: NSColor) {
    let line = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color])
    line.draw(at: NSPoint(x: (600 - line.size().width) / 2, y: y))
}

for scale in [1, 2] {
    let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 600 * scale, pixelsHigh: 340 * scale,
                                 bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                 colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: image)!
    NSGraphicsContext.current!.cgContext.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
    let bounds = NSRect(x: 0, y: 0, width: 600, height: 340)
    NSGradient(starting: .white, ending: NSColor(srgbRed: 0.93, green: 0.95, blue: 1, alpha: 1))!
        .draw(in: bounds, angle: -90)
    label("Drag The Game of Life to Applications", y: 274,
          font: .systemFont(ofSize: 23, weight: .semibold), color: ink)

    // AppKit measures from the bottom, Finder from the top. Both icons are at y = 156.
    let arrow = NSBezierPath()
    arrow.move(to: NSPoint(x: 258, y: 184))
    arrow.line(to: NSPoint(x: 342, y: 184))
    arrow.move(to: NSPoint(x: 326, y: 200))
    arrow.line(to: NSPoint(x: 342, y: 184))
    arrow.line(to: NSPoint(x: 326, y: 168))
    arrow.lineJoinStyle = .round
    arrow.lineCapStyle = .round
    arrow.lineWidth = 5
    blue.setStroke()
    arrow.stroke()
    label("Then open the app from Applications.", y: 38,
          font: .systemFont(ofSize: 15, weight: .medium), color: ink.withAlphaComponent(0.75))
    NSGraphicsContext.restoreGraphicsState()
    image.size = bounds.size
    let file = scale == 1 ? "install.png" : "install@2x.png"
    try image.representation(using: .png, properties: [:])!.write(to: directory.appendingPathComponent(file))
}
