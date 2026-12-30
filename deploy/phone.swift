import Foundation
import CoreImage
import AppKit

// Generate the QR code on the Mac. The private invitation never goes to a QR service.
guard let link = readLine(), link.range(of: #"^https://travel\.codyluo\.com/join#invite=[a-f0-9]{64}$"#, options: .regularExpression) != nil else {
    print("暂时无法获取链接，请确认云端服务已启动后再试。")
    exit(1)
}
let qr = CIFilter(name: "CIQRCodeGenerator")!
qr.setValue(Data(link.utf8), forKey: "inputMessage")
qr.setValue("M", forKey: "inputCorrectionLevel")
let image = qr.outputImage!.transformed(by: CGAffineTransform(scaleX: 12, y: 12))
let context = CIContext(options: [.useSoftwareRenderer: true])
let bitmap = context.createCGImage(image, from: image.extent)!
let png = NSBitmapImageRep(cgImage: bitmap).representation(using: .png, properties: [:])!
let html = """
<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>北海道之旅 · 手机访问</title>
<style>
*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100vh;background:#f0f5fa;color:#152a42;font:16px/1.6 system-ui}
main{text-align:center;background:white;max-width:410px;width:94%;padding:32px 24px;border-radius:24px;box-shadow:0 8px 32px #112d5312}h1{font-size:24px;margin:0}
p{margin:6px 0;color:#486078}img{display:block;margin:25px auto;width:78%;image-rendering:pixelated}
a{display:block;text-decoration:none;padding:12px;background:#2056c8;color:white;border-radius:14px;font-weight:600}
small{display:block;line-height:1.6;color:#596b80;margin-top:16px}
</style><main><h1>北海道之旅</h1><p>travel.codyluo.com</p><p>用 iPhone 相机扫码，在 Safari 中打开</p>
<img src="data:image/png;base64,\(png.base64EncodedString())" alt="私人行程二维码">
<a href="\(link)" rel="noreferrer">在这台设备打开行程</a>
<small>请勿分享二维码或链接，持有者可以查看并编辑行程。<br>请保存此页面，仅在自己的设备上使用。</small></main></html>
"""
let file=URL(fileURLWithPath: CommandLine.arguments[1])
try Data(html.utf8).write(to: file, options: .atomic)
try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
