import Foundation
import PDFKit
import Vision
import AppKit

let raw = FileHandle.standardInput.readDataToEndOfFile()
guard let doc = PDFDocument(data: raw), let index = Int(CommandLine.arguments[1]),
      let page = doc.page(at:index-1) else { exit(1) }
let size = page.bounds(for:.mediaBox).size
let scale = 1850.0 / max(size.width,size.height)
guard scale.isFinite && scale > 0 else { exit(1) }
let image = page.thumbnail(of:NSSize(width:size.width*scale,height:size.height*scale),for:.mediaBox)
guard let cg = image.cgImage(forProposedRect:nil,context:nil,hints:nil) else { exit(1) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
try VNImageRequestHandler(cgImage:cg,options:[:]).perform([request])
for line in request.results ?? [] {
  if let candidate = line.topCandidates(1).first { print(candidate.string) }
}
