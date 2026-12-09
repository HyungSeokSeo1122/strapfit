// Colors and small shared controls (port of the CSS variables and buttons in src/styles.css).
import SwiftUI

enum Theme {
    static let bg = Color(red: 0x1c / 255, green: 0x1b / 255, blue: 0x1a / 255)
    static let surface = Color(red: 0x2a / 255, green: 0x28 / 255, blue: 0x26 / 255)
    static let text = Color(red: 0xf4 / 255, green: 0xef / 255, blue: 0xe8 / 255)
    static let muted = Color(red: 0xa3 / 255, green: 0x9b / 255, blue: 0x91 / 255)
    static let accent = Color(red: 0xc8 / 255, green: 0x87 / 255, blue: 0x4a / 255)
    static let danger = Color(red: 0.9, green: 0.38, blue: 0.33)
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Theme.bg)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(Theme.accent.opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.35), in: RoundedRectangle(cornerRadius: 14))
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    var danger = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.medium))
            .foregroundStyle(danger ? Theme.danger : Theme.text)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Theme.surface.opacity(configuration.isPressed ? 0.7 : 1), in: RoundedRectangle(cornerRadius: 12))
            .opacity(enabled ? 1 : 0.4)
    }
}

/// Selectable card ("choice" in the web CSS).
struct ChoiceCard: View {
    var title: String
    var hint: String?
    var on: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                if let hint { Text(hint).font(.caption).foregroundStyle(Theme.muted) }
            }
            .foregroundStyle(Theme.text)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(on ? Theme.accent : .clear, lineWidth: 2))
        }
        .buttonStyle(.plain)
    }
}

/// Top bar used by the full screen flows.
struct TopBar: View {
    var title: String
    var meta: String?
    var onBack: () -> Void

    var body: some View {
        HStack {
            Button(action: onBack) {
                Image(systemName: "chevron.left").font(.headline).frame(width: 44, height: 44)
            }
            .accessibilityLabel(tr("common.back"))
            Spacer()
            Text(title).font(.headline)
            Spacer()
            Text(meta ?? "").font(.caption).foregroundStyle(Theme.muted).frame(width: 44)
        }
        .foregroundStyle(Theme.text)
        .padding(.horizontal, 4)
    }
}

/// One-line tip shown above a step until the first guitar/strap is saved (web: Art.tsx tips).
struct TipLine: View {
    var text: String
    var body: some View {
        Label(text, systemImage: "lightbulb")
            .font(.footnote)
            .foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ErrorText: View {
    var text: String
    var body: some View {
        Text(text).font(.footnote).foregroundStyle(Theme.danger).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Short message at the bottom of the screen (web: Notices.tsx toasts).
struct Banner: Identifiable, Equatable {
    let id = UUID()
    var text: String
    var isError = false
}

struct BannerView: View {
    var banner: Banner
    var body: some View {
        Text(banner.text)
            .font(.footnote)
            .foregroundStyle(banner.isError ? .white : Theme.text)
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(banner.isError ? Theme.danger : Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            .shadow(radius: 8)
            .padding(.horizontal, 16)
    }
}
