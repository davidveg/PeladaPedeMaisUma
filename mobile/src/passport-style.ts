import type { Appearance, MobilePalette } from "./theme";
import type { SeasonPassportStamp } from "@/types";

const passportResultPalette: Record<SeasonPassportStamp["result"], {
  backgroundColor: string;
  borderColor: string;
  badgeBackgroundColor: string;
  textColor: string;
}> = {
  WIN: { backgroundColor: "#EAF7EF", borderColor: "#72B991", badgeBackgroundColor: "#D3EFDE", textColor: "#176A40" },
  LOSS: { backgroundColor: "#FFF0EE", borderColor: "#D98D84", badgeBackgroundColor: "#FAD9D5", textColor: "#A83229" },
  DRAW: { backgroundColor: "#EEF1EF", borderColor: "#AAB5AF", badgeBackgroundColor: "#DDE3DF", textColor: "#52615A" },
  ABSENT: { backgroundColor: "#F1F4F2", borderColor: "#AEB9B3", badgeBackgroundColor: "#E1E7E3", textColor: "#5F6D65" },
};

export function passportResultStyle(result: SeasonPassportStamp["result"], appearance: Appearance, colors: MobilePalette) {
  if (appearance === "light") return passportResultPalette[result];

  if (result === "WIN") {
    return { backgroundColor: colors.successSoft, borderColor: colors.success, badgeBackgroundColor: colors.card, textColor: colors.success };
  }
  if (result === "LOSS") {
    return { backgroundColor: colors.dangerSoft, borderColor: colors.danger, badgeBackgroundColor: colors.card, textColor: colors.danger };
  }
  return { backgroundColor: colors.surface, borderColor: colors.outline, badgeBackgroundColor: colors.card, textColor: colors.muted };
}
