export const LANG_STORAGE_KEY = "cleanward_lang";

export const LANGUAGES = [
  { id: "en", label: "EN", name: "English" },
  { id: "hi", label: "हिं", name: "हिंदी" },
  { id: "kn", label: "ಕನ್ನ", name: "ಕನ್ನಡ" }
];

const DICT = {
  en: {
    residentPortal: "Resident Portal",
    driverPortal: "Driver Portal",
    adminPortal: "Admin Portal",
    portals: "← Portals",
    choosePortal: "Choose Your Portal",
    selectRoleHint: "Select the role you want to enter. Once inside, only that portal is displayed.",
    tabToday: "Today & ETA",
    tabSchedule: "Schedule",
    tabComplaints: "Complaints",
    tabOverflow: "Overflow",
    tabGuide: "Guide & Bulk",
    tabRate: "Rate",
    heatmap: "Heatmap",
    voiceCmd: "Voice Command",
    blockedRoad: "Blocked Road",
    editProfile: "Profile & Password",
    monthlyReport: "Monthly Ward Report",
    greenPoints: "Green Points",
    eveningReminder: "Evening Pickup Reminder",
    stopsAwayAlert: "Alert when truck is 1–2 stops away"
  },
  hi: {
    residentPortal: "निवासी पोर्टल",
    driverPortal: "ड्राइवर पोर्टल",
    adminPortal: "प्रशासन पोर्टल",
    portals: "← पोर्टल",
    choosePortal: "अपना पोर्टल चुनें",
    selectRoleHint: "अपनी भूमिका चुनें। अंदर जाने पर केवल वही पोर्टल दिखेगा।",
    tabToday: "आज और समय",
    tabSchedule: "समय-सारिणी",
    tabComplaints: "शिकायतें",
    tabOverflow: "ओवरफ़्लो",
    tabGuide: "गाइड व बल्क",
    tabRate: "रेटिंग",
    heatmap: "हीटमैप",
    voiceCmd: "वॉइस कमांड",
    blockedRoad: "सड़क बंद",
    editProfile: "प्रोफ़ाइल व पासवर्ड",
    monthlyReport: "मासिक वार्ड रिपोर्ट",
    greenPoints: "ग्रीन पॉइंट्स",
    eveningReminder: "शाम का पिकअप रिमाइंडर",
    stopsAwayAlert: "ट्रक 1–2 स्टॉप दूर होने पर अलर्ट"
  },
  kn: {
    residentPortal: "ನಿವಾಸಿ ಪೋರ್ಟಲ್",
    driverPortal: "ಚಾಲಕ ಪೋರ್ಟಲ್",
    adminPortal: "ಆಡಳಿತ ಪೋರ್ಟಲ್",
    portals: "← ಪೋರ್ಟಲ್",
    choosePortal: "ನಿಮ್ಮ ಪೋರ್ಟಲ್ ಆಯ್ಕೆಮಾಡಿ",
    selectRoleHint: "ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ. ಒಳಗೆ ಹೋದ ನಂತರ ಅದೇ ಪೋರ್ಟಲ್ ಮಾತ್ರ ಕಾಣಿಸುತ್ತದೆ.",
    tabToday: "ಇಂದು & ಸಮಯ",
    tabSchedule: "ವೇಳಾಪಟ್ಟಿ",
    tabComplaints: "ದೂರುಗಳು",
    tabOverflow: "ಓವರ್‌ಫ್ಲೋ",
    tabGuide: "ಮಾರ್ಗದರ್ಶಿ",
    tabRate: "ರೇಟಿಂಗ್",
    heatmap: "ಹೀಟ್‌ಮ್ಯಾಪ್",
    voiceCmd: "ವಾಯ್ಸ್ ಕಮಾಂಡ್",
    blockedRoad: "ರಸ್ತೆ ತಡೆ",
    editProfile: "ಪ್ರೊಫೈಲ್ & ಪಾಸ್‌ವರ್ಡ್",
    monthlyReport: "ಮಾಸಿಕ ವಾರ್ಡ್ ವರದಿ",
    greenPoints: "ಗ್ರೀನ್ ಪಾಯಿಂಟ್ಸ್",
    eveningReminder: "ಸಂಜೆ ಪಿಕಪ್ ಜ್ಞಾಪನೆ",
    stopsAwayAlert: "ಟ್ರಕ್ 1–2 ಸ್ಟಾಪ್ ದೂರದಲ್ಲಿದ್ದಾಗ ಎಚ್ಚರಿಕೆ"
  }
};

export function getInitialLang() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && DICT[saved]) return saved;
  } catch {
    // ignore
  }
  return "en";
}

export function t(lang, key) {
  return DICT[lang]?.[key] || DICT.en[key] || key;
}
