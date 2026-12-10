// swift-tools-version:5.5

import PackageDescription

let package = Package(
  name: "tauri-plugin-tenzi-push",
  platforms: [
    .iOS(.v13)
  ],
  products: [
    .library(
      name: "tauri-plugin-tenzi-push",
      type: .static,
      targets: ["tauri-plugin-tenzi-push"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-tenzi-push",
      dependencies: [
        .byName(name: "Tauri")
      ],
      path: "Sources")
  ]
)
