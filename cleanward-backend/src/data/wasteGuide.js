export const WASTE_SORTING_GUIDE = [
  { item: "Vegetable & fruit peels", category: "Wet", bin: "Green Bin", tip: "Compostable kitchen waste. Drain excess water first." },
  { item: "Leftover cooked food", category: "Wet", bin: "Green Bin", tip: "Keep covered to prevent pests and odour." },
  { item: "Tea leaves & coffee grounds", category: "Wet", bin: "Green Bin", tip: "Great for home or community composting." },
  { item: "Coconut shells", category: "Wet", bin: "Green Bin", tip: "Slow-composting organic waste; keep separate if possible." },
  { item: "Eggshells & flowers", category: "Wet", bin: "Green Bin", tip: "Crush eggshells slightly before composting." },
  { item: "Garden leaves & twigs", category: "Wet", bin: "Green Bin", tip: "Ideal for leaf compost pits." },
  { item: "Fish & meat bones", category: "Wet", bin: "Green Bin", tip: "Wrap lightly in newspaper for daily wet pickup." },
  { item: "Plastic bottles (PET)", category: "Dry", bin: "Blue Bin", tip: "Rinse, crush flat, and recap before recycling." },
  { item: "Milk packets & tetra packs", category: "Dry", bin: "Blue Bin", tip: "Rinse clean and dry before placing in dry waste." },
  { item: "Newspapers & magazines", category: "Dry", bin: "Blue Bin", tip: "Tie in flat bundles; keep dry." },
  { item: "Cardboard boxes", category: "Dry", bin: "Blue Bin", tip: "Flatten boxes to save truck space." },
  { item: "Glass bottles & jars", category: "Dry", bin: "Blue Bin", tip: "Rinse; wrap broken glass in thick paper and label." },
  { item: "Metal cans & foil", category: "Dry", bin: "Blue Bin", tip: "Rinse clean food tins before recycling." },
  { item: "Old clothes & rags", category: "Dry", bin: "Blue Bin", tip: "Donate wearable clothes; bag worn fabric separately." },
  { item: "Thermocol / styrofoam", category: "Dry", bin: "Blue Bin", tip: "Keep clean and dry for dry-waste collection centres." },
  { item: "Batteries (AA, AAA, phone)", category: "Hazardous", bin: "Red / E-Waste", tip: "Never mix with wet waste — toxic heavy metals leak into soil." },
  { item: "Expired medicines & tablets", category: "Hazardous", bin: "Red Bin", tip: "Keep in original strips; do not flush down drains." },
  { item: "Used syringes & sanitary waste", category: "Hazardous", bin: "Red Bin", tip: "Wrap securely in paper and mark with a red dot/cross." },
  { item: "Tube lights, CFL & LED bulbs", category: "Hazardous", bin: "Red / E-Waste", tip: "Contains mercury/electronics — wrap to avoid breakage." },
  { item: "Paint tins, thinners & solvents", category: "Hazardous", bin: "Red Bin", tip: "Hand over sealed at municipal hazardous drop-off." },
  { item: "Pesticides & mosquito sprays", category: "Hazardous", bin: "Red Bin", tip: "Aerosol cans can explode if compacted." },
  { item: "Old phones, chargers & cables", category: "E-Waste", bin: "E-Waste Drop-off", tip: "Give to authorized e-waste recycler or book bulk pickup." },
  { item: "Laptops, keyboards & routers", category: "E-Waste", bin: "E-Waste Drop-off", tip: "Wipe personal data before handing over." },
  { item: "Broken furniture & mattresses", category: "Bulk", bin: "Bulk Pickup", tip: "Book a bulk waste pickup slot — regular tippers can't load these." },
  { item: "Construction rubble & tiles", category: "Bulk", bin: "Bulk Pickup", tip: "Book a separate C&D debris collection." },
  { item: "Diapers & soiled bandages", category: "Reject", bin: "Red Bin", tip: "Wrap tightly in newspaper and mark clearly for crew safety." }
];

function stemTerm(word) {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 3 && word.endsWith("es")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s")) return word.slice(0, -1);
  return word;
}

export function searchWasteGuide(query = "") {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return WASTE_SORTING_GUIDE;
  const stem = stemTerm(q);
  return WASTE_SORTING_GUIDE.filter((entry) => {
    const haystack = `${entry.item} ${entry.category} ${entry.bin} ${entry.tip}`.toLowerCase();
    if (haystack.includes(q) || haystack.includes(stem)) return true;
    return haystack
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .some((w) => stemTerm(w) === stem || stemTerm(w).startsWith(stem));
  });
}
