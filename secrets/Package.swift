// swift-tools-version:6.0
import PackageDescription

let package = Package(
  name: "secrets",
  platforms: [.macOS(.v13)],
  products: [
    .library(name: "SecretsCore", targets: ["SecretsCore"]),
    .executable(name: "patchbay-secret", targets: ["patchbay-secret"]),
  ],
  targets: [
    .target(name: "SecretsCore"),
    .executableTarget(name: "patchbay-secret", dependencies: ["SecretsCore"]),
    .testTarget(name: "SecretsCoreTests", dependencies: ["SecretsCore"]),
  ],
  swiftLanguageModes: [.v5]
)
