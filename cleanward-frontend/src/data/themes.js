export const THEME_STORAGE_KEY = "cleanward_theme_v1";

export const THEMES = [
  {
    id: "morning",
    label: "Morning Eco",
    shortLabel: "Morning",
    swatch: "linear-gradient(135deg, #10b981 0%, #0d9488 55%, #e0f7f2 100%)",
    isDark: false,
    canvas: {
      bgBase: "#eef7f3",
      imageFilter: "brightness(1.04) saturate(1.08) contrast(0.96)",
      scrim:
        "linear-gradient(180deg, rgba(246, 252, 249, 0.58) 0%, rgba(236, 247, 242, 0.44) 48%, rgba(226, 242, 236, 0.64) 100%), radial-gradient(ellipse at 18% 0%, rgba(255, 250, 232, 0.36) 0%, transparent 56%), radial-gradient(ellipse at 85% 92%, rgba(186, 238, 220, 0.30) 0%, transparent 55%)",
      canvasOpacity: 0.85,
      hexRgb: "13,148,136",
      hexFillRgb: "16,185,129",
      blobs: [
        { x: 0.18, y: 0.22, r: 0.42, hue: 158, speed: 0.00018, phase: 0 },
        { x: 0.78, y: 0.16, r: 0.36, hue: 186, speed: 0.00013, phase: 1.2 },
        { x: 0.50, y: 0.80, r: 0.44, hue: 146, speed: 0.00020, phase: 2.4 },
        { x: 0.14, y: 0.76, r: 0.30, hue: 46,  speed: 0.00014, phase: 3.6 }
      ],
      blobLightness: [76, 82, 88],
      blobAlpha: [0.16, 0.07],
      partLight: 52,
      partHues: [152, 46]
    },
    trail: [
      "rgba(13,148,136,0)",
      "rgba(16,185,129,0.14)",
      "rgba(13,148,136,0.34)",
      "rgba(5,150,105,0.52)",
      "rgba(16,185,129,0.10)"
    ],
    cursor: {
      hoverBorder: "rgba(5,150,105,0.95)",
      hoverBg: "rgba(16,185,129,0.10)",
      border: "rgba(13,148,136,0.60)",
      bg: "rgba(16,185,129,0.04)"
    },
    wordGlow: {
      rgb: "4,120,87",
      shadowRgb: "16,185,129",
      minAlpha: 0.72
    }
  },
  {
    id: "sunset",
    label: "Golden Hour",
    shortLabel: "Golden",
    swatch: "linear-gradient(135deg, #f59e0b 0%, #ea580c 48%, #0d9488 100%)",
    isDark: false,
    canvas: {
      bgBase: "#fcf5ec",
      imageFilter: "brightness(1.03) saturate(1.16) sepia(0.18) contrast(0.97)",
      scrim:
        "linear-gradient(180deg, rgba(255, 248, 236, 0.62) 0%, rgba(254, 242, 224, 0.46) 46%, rgba(244, 242, 232, 0.66) 100%), radial-gradient(ellipse at 14% 8%, rgba(253, 186, 116, 0.34) 0%, transparent 56%), radial-gradient(ellipse at 86% 88%, rgba(153, 246, 228, 0.28) 0%, transparent 54%)",
      canvasOpacity: 0.85,
      hexRgb: "217,119,6",
      hexFillRgb: "245,158,11",
      blobs: [
        { x: 0.16, y: 0.20, r: 0.42, hue: 30,  speed: 0.00018, phase: 0 },
        { x: 0.78, y: 0.18, r: 0.34, hue: 14,  speed: 0.00014, phase: 1.2 },
        { x: 0.56, y: 0.80, r: 0.42, hue: 168, speed: 0.00019, phase: 2.4 },
        { x: 0.88, y: 0.64, r: 0.28, hue: 42,  speed: 0.00015, phase: 3.6 }
      ],
      blobLightness: [76, 84, 90],
      blobAlpha: [0.16, 0.07],
      partLight: 54,
      partHues: [32, 168]
    },
    trail: [
      "rgba(234,88,12,0)",
      "rgba(245,158,11,0.16)",
      "rgba(217,119,6,0.34)",
      "rgba(13,148,136,0.48)",
      "rgba(251,191,36,0.12)"
    ],
    cursor: {
      hoverBorder: "rgba(194,65,12,0.92)",
      hoverBg: "rgba(245,158,11,0.10)",
      border: "rgba(217,119,6,0.62)",
      bg: "rgba(245,158,11,0.05)"
    },
    wordGlow: {
      rgb: "180,83,9",
      shadowRgb: "245,158,11",
      minAlpha: 0.74
    }
  },
  {
    id: "night",
    label: "Emerald Night",
    shortLabel: "Night",
    swatch: "linear-gradient(135deg, #090f0c 0%, #14532d 55%, #4ade80 100%)",
    isDark: true,
    canvas: {
      bgBase: "#090f0c",
      imageFilter: "brightness(0.68) contrast(1.06) saturate(0.95)",
      scrim:
        "linear-gradient(180deg, rgba(7, 16, 11, 0.72) 0%, rgba(9, 15, 12, 0.56) 48%, rgba(6, 13, 9, 0.80) 100%), radial-gradient(ellipse at center, rgba(16, 52, 32, 0.14) 0%, rgba(6, 12, 8, 0.72) 100%)",
      canvasOpacity: 0.78,
      hexRgb: "74,222,128",
      hexFillRgb: "74,222,128",
      blobs: [
        { x: 0.18, y: 0.22, r: 0.38, hue: 152, speed: 0.00018, phase: 0 },
        { x: 0.72, y: 0.15, r: 0.32, hue: 168, speed: 0.00013, phase: 1.2 },
        { x: 0.55, y: 0.78, r: 0.42, hue: 142, speed: 0.00021, phase: 2.4 },
        { x: 0.88, y: 0.65, r: 0.28, hue: 180, speed: 0.00016, phase: 3.6 }
      ],
      blobLightness: [38, 30, 20],
      blobAlpha: [0.13, 0.06],
      partLight: 65,
      partHues: [152, 168]
    },
    trail: [
      "rgba(74,222,128,0)",
      "rgba(74,222,128,0.18)",
      "rgba(74,222,128,0.52)",
      "rgba(200,255,220,0.82)",
      "rgba(74,222,128,0.12)"
    ],
    cursor: {
      hoverBorder: "rgba(74,222,128,1)",
      hoverBg: "rgba(74,222,128,0.10)",
      border: "rgba(74,222,128,0.65)",
      bg: "transparent"
    },
    wordGlow: {
      rgb: "74,222,128",
      shadowRgb: "74,222,128",
      minAlpha: 0.55
    }
  }
];

export function getThemeById(id) {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

export function getInitialThemeId() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return "morning";
}
