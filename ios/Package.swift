// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "StrapFitCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "StrapFitCore", targets: ["StrapFitCore"]),
    ],
    targets: [
        .target(name: "StrapFitCore"),
        .testTarget(name: "StrapFitCoreTests", dependencies: ["StrapFitCore"]),
    ]
)
