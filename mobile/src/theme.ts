export type Appearance = "light" | "dark";

export const colors = {
  green: "#0B3D2E", greenLight: "#176B4D", cream: "#F6F4EC", card: "#FFFFFF", text: "#17221D",
  muted: "#66756E", border: "#DDE4DF", blue: "#1769AA", blueSoft: "#E9F4FF", yellow: "#D49B00",
  yellowSoft: "#FFF7D6", danger: "#B42318", dangerSoft: "#FEECEB", success: "#177245",
  successSoft: "#E5F4EA", warning: "#795B08", warningSoft: "#FFF7D6", info: "#315D6F", infoSoft: "#EDF4F7",
  surface: "#F0F5F2", secondary: "#FFFFFF", input: "#FFFFFF", placeholder: "#87928D", outline: "#0B3D2E",
  header: "#0B3D2E", headerText: "#FFFFFF", headerAccent: "#D9F36B",
  navigation: "#FFFFFF", navigationMuted: "#7A847F",
  primary: "#0B3D2E", onPrimary: "#FFFFFF", selectedSoft: "#E5F0E9", selectedText: "#0B3D2E",
  onDanger: "#FFFFFF",
};

export type MobilePalette = typeof colors;

type IdentityColors = {
  appPrimaryColor: string;
  appSecondaryColor: string;
  appBackgroundColor: string;
  appTextColor: string;
  teamBlueColor: string;
  teamYellowColor: string;
};

function rgb(color: string) {
  const value = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  return value ? [0, 2, 4].map(index => Number.parseInt(value.slice(index, index + 2), 16)) : null;
}

function identityColor(color: string, fallback: string) {
  return rgb(color) ? color : fallback;
}

export function mixColor(first: string, second: string, weight: number) {
  const from = rgb(first);
  const to = rgb(second);
  if (!from || !to) return first;
  return "#" + from.map((value, index) => Math.round(value + (to[index] - value) * weight).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function luminance(color: string) {
  const channels = rgb(color);
  if (!channels) return 0;
  return channels.reduce((sum, channel, index) => {
    const value = channel / 255;
    const linear = value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    return sum + linear * [.2126, .7152, .0722][index];
  }, 0);
}

export function contrastRatio(first: string, second: string) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

export function onColor(background: string) {
  return contrastRatio("#FFFFFF", background) >= contrastRatio("#000000", background) ? "#FFFFFF" : "#000000";
}

export function readableColor(color: string, backgrounds: readonly string[], minimum = 4.5, target = onColor(backgrounds[0])) {
  const acceptable = (value: string) => backgrounds.every(background => contrastRatio(value, background) >= minimum);
  if (acceptable(color)) return color;
  for (let step = 1; step < 100; step += 1) {
    const candidate = mixColor(color, target, step / 100);
    if (acceptable(candidate)) return candidate;
  }
  return target;
}

export function createMobilePalette(config: IdentityColors, appearance: Appearance): MobilePalette {
  const primary = identityColor(config.appPrimaryColor, colors.green);
  const accent = identityColor(config.appSecondaryColor, colors.headerAccent);
  const background = identityColor(config.appBackgroundColor, colors.cream);
  const ink = identityColor(config.appTextColor, colors.text);
  const blue = identityColor(config.teamBlueColor, colors.blue);
  const yellow = identityColor(config.teamYellowColor, colors.yellow);
  if (appearance === "light") {
    return {
      ...colors, green: primary, greenLight: primary, cream: background, text: ink,
      header: primary, primary, outline: primary, selectedText: primary, headerAccent: accent,
      blue, yellow, blueSoft: `${blue}20`, yellowSoft: `${yellow}20`,
    };
  }

  // Keep the surfaces dark even when the published identity uses a very light primary color.
  const surfaceTint = readableColor(primary, ["#FFFFFF"], 8, "#000000");
  const cream = mixColor(mixColor("#111218", background, .025), surfaceTint, .25);
  const card = mixColor(mixColor(cream, "#FFFFFF", .052), surfaceTint, .14);
  const surface = mixColor(card, "#FFFFFF", .031);
  const input = surface;
  const navigation = mixColor(cream, card, .52);
  const header = readableColor(mixColor("#14151A", primary, .78), ["#FFFFFF"], 6, "#000000");
  const secondary = mixColor(card, surfaceTint, .21);
  const selectedSoft = mixColor(surface, accent, .18);
  const text = readableColor(mixColor("#F7F8F8", ink, .05), [cream, card, surface, selectedSoft], 7, "#FFFFFF");
  const muted = readableColor(mixColor(text, card, .3), [card, navigation, surface], 5.5, "#FFFFFF");
  const green = readableColor(mixColor(primary, "#FFFFFF", .48), [cream, card, secondary, surface], 6.5, "#FFFFFF");
  const action = readableColor(mixColor(accent, "#FFFFFF", .18), [card, cream], 5, "#FFFFFF");
  const status = (tone: string) => readableColor(tone, [cream, card, surface, mixColor(card, tone, .16)], 4.5, "#FFFFFF");
  return {
    cream, card, surface, secondary, input, text, muted, placeholder: muted, green, greenLight: green,
    border: mixColor(card, green, .20),
    outline: readableColor(mixColor(primary, "#FFFFFF", .27), [secondary, cream, input], 3, "#FFFFFF"),
    header, headerText: "#FFFFFF", headerAccent: readableColor(accent, [header], 4.5, "#FFFFFF"),
    navigation, navigationMuted: muted, primary: action, onPrimary: onColor(action), selectedSoft,
    selectedText: readableColor(mixColor(accent, "#FFFFFF", .28), [selectedSoft, navigation], 6.5, "#FFFFFF"),
    blue, yellow, blueSoft: mixColor(card, blue, .13), yellowSoft: mixColor(card, yellow, .13),
    danger: status("#FF9188"), dangerSoft: mixColor(card, "#FF9188", .16), onDanger: "#22120F",
    success: status("#78DBA2"), successSoft: mixColor(card, "#78DBA2", .16),
    warning: status("#F2C96C"), warningSoft: mixColor(card, "#F2C96C", .16),
    info: status("#97D2EC"), infoSoft: mixColor(card, "#97D2EC", .16),
  };
}

export const shadow = { shadowColor: "#0B3D2E", shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 } as const;
