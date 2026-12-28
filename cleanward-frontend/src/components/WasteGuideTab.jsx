import React, { useEffect, useState } from "react";
import { aiApi, publicApi, residentApi } from "../lib/api.js";
import { fmtAgo, todayISO } from "../data/seedData.js";

const CAT_BADGE = {
  Wet: "green",
  Dry: "blue",
  Hazardous: "red",
  "E-Waste": "amber",
  Bulk: "gray",
  Reject: "red"
};

export default function WasteGuideTab({ state, area, backendConnected, nowMs, addToast }) {
  const [query, setQuery] = useState("");
  const [guideItems, setGuideItems] = useState([]);
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState(null);
  const [aiAsking, setAiAsking] = useState(false);
  const [bulkPickups, setBulkPickups] = useState([]);
  const [greenData, setGreenData] = useState({ totalPoints: 0, history: [], leaderboard: [], totalAwarded: 0 });
  const [bulkForm, setBulkForm] = useState({
    areaId: area?.id || "",
    itemType: "Furniture",
    preferredDate: todayISO(),
    description: "",
    phone: state.session?.residentPhone || ""
  });

  useEffect(() => {
    setBulkForm((f) => ({ ...f, areaId: area?.id || f.areaId }));
  }, [area?.id]);

  useEffect(() => {
    if (!backendConnected) return;
    const timer = setTimeout(() => {
      publicApi
        .wasteGuide(query)
        .then((res) => setGuideItems(res.data || []))
        .catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [query, backendConnected]);

  const loadExtras = () => {
    if (!backendConnected) return;
    residentApi
      .getBulkPickups()
      .then((res) => setBulkPickups(res.data || []))
      .catch(() => {});
    residentApi
      .getGreenPoints(state.session?.residentPhone || "")
      .then((res) => setGreenData((prev) => ({ ...prev, ...(res.data || {}) })))
      .catch(() => {});
    residentApi
      .getGreenPoints("")
      .then((res) => {
        if (res.data?.leaderboard) {
          setGreenData((prev) => ({
            ...prev,
            leaderboard: res.data.leaderboard,
            totalAwarded: res.data.totalAwarded || 0
          }));
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadExtras();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendConnected, state.session?.residentPhone]);

  const handleBulkSubmit = async (e) => {
    e.preventDefault();
    if (!bulkForm.areaId) {
      addToast("Select a collection area first.", "warning");
      return;
    }
    try {
      const res = await residentApi.createBulkPickup({
        areaId: bulkForm.areaId,
        itemType: bulkForm.itemType,
        preferredDate: bulkForm.preferredDate,
        description: bulkForm.description.trim(),
        phone: bulkForm.phone.trim()
      });
      setBulkPickups((prev) => [res.data, ...prev]);
      setBulkForm((f) => ({ ...f, description: "" }));
      addToast(`Bulk pickup ${res.data.id} booked!`, "success");
    } catch (err) {
      addToast(err.message || "Could not book bulk pickup.", "danger");
    }
  };

  const handleAskAi = async (e) => {
    e.preventDefault();
    const q = aiQuestion.trim();
    if (q.length < 2) return;
    setAiAsking(true);
    try {
      const res = await aiApi.wasteChat(q);
      setAiAnswer(res.data);
    } catch (err) {
      addToast(err.message || "AI assistant unavailable.", "warning");
    } finally {
      setAiAsking(false);
    }
  };

  return (
    <div className="stack">
      <div className="card compact" style={{ background: "var(--surface-muted)" }}>
        <div className="between" style={{ flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          <div>
            <strong style={{ fontSize: 14.5 }}>✨ AI Waste Sorting Assistant</strong>
            <div className="help">Ask in plain English where any item goes (e.g., "where do I throw broken glass or expired medicines?").</div>
          </div>
          {aiAnswer?.engine && <span className="badge blue">{aiAnswer.engine === "gemini" ? "Gemini AI" : "Smart Assistant"}</span>}
        </div>
        <form className="row-wrap" style={{ gap: 8 }} onSubmit={handleAskAi}>
          <input
            type="text"
            className="input"
            style={{ flex: "1 1 260px" }}
            placeholder="Ask: e.g. old phone battery, coconut shell, oily pizza box..."
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            required
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={aiAsking || !backendConnected}>
            {aiAsking ? "Thinking…" : "Ask AI"}
          </button>
        </form>
        {aiAnswer && (
          <div className="notice success" style={{ marginTop: 10, padding: "10px 12px" }}>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
              <div>{aiAnswer.answer.replace(/\*\*/g, "")}</div>
              {(aiAnswer.matches || []).length > 0 && (
                <div className="row-wrap" style={{ gap: 6, marginTop: 6 }}>
                  {aiAnswer.matches.map((m) => (
                    <span key={m.item} className={`badge ${CAT_BADGE[m.category] || "gray"}`}>
                      {m.item} → {m.bin}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="grid-asymmetric">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Waste Sorting Guide</h3>
              <p className="card-sub">Search any household item to check if it is Wet, Dry, Hazardous, E-Waste, or Bulk.</p>
            </div>
          </div>
          <input
            type="search"
            className="input"
            placeholder="Search e.g. battery, coconut, medicine, cardboard..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <div className="stack-sm" style={{ maxHeight: 420, overflowY: "auto" }}>
            {guideItems.length === 0 ? (
              <div className="empty"><p>No matching items found.</p></div>
            ) : (
              guideItems.map((g) => (
                <div key={g.item} className="card compact" style={{ background: "var(--surface-muted)" }}>
                  <div className="between" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 13.5 }}>{g.item}</strong>
                    <div className="row-wrap" style={{ gap: 4 }}>
                      <span className={`badge ${CAT_BADGE[g.category] || "gray"}`}>{g.category}</span>
                      <span className="badge gray">{g.bin}</span>
                    </div>
                  </div>
                  <div className="help" style={{ marginTop: 4 }}>{g.tip}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Book Bulk Waste Pickup</h3>
                <p className="card-sub">Schedule collection for furniture, old appliances, e-waste, or debris.</p>
              </div>
            </div>
            <form className="stack-sm" onSubmit={handleBulkSubmit}>
              <div className="grid-2">
                <div className="field">
                  <label>Area</label>
                  <select className="select" value={bulkForm.areaId} onChange={(e) => setBulkForm((f) => ({ ...f, areaId: e.target.value }))} required disabled={state.areas.length === 0}>
                    {state.areas.length === 0 ? (
                      <option value="">No areas configured yet</option>
                    ) : (
                      state.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)
                    )}
                  </select>
                </div>
                <div className="field">
                  <label>Item Type</label>
                  <select className="select" value={bulkForm.itemType} onChange={(e) => setBulkForm((f) => ({ ...f, itemType: e.target.value }))}>
                    <option>Furniture</option>
                    <option>Old appliances</option>
                    <option>Construction debris</option>
                    <option>Garden waste</option>
                    <option>E-Waste</option>
                    <option>Other</option>
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Preferred Date</label>
                  <input type="date" className="input" value={bulkForm.preferredDate} onChange={(e) => setBulkForm((f) => ({ ...f, preferredDate: e.target.value }))} required />
                </div>
                <div className="field">
                  <label>Phone (optional)</label>
                  <input type="tel" maxLength={10} className="input tabular" placeholder="10-digit phone" value={bulkForm.phone} onChange={(e) => setBulkForm((f) => ({ ...f, phone: e.target.value }))} />
                </div>
              </div>
              <div className="field">
                <label>Details & Landmark</label>
                <textarea className="textarea" minLength={4} placeholder="Describe item size, count, and gate landmark..." value={bulkForm.description} onChange={(e) => setBulkForm((f) => ({ ...f, description: e.target.value }))} required />
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={state.areas.length === 0}>
                {state.areas.length === 0 ? "Areas Pending Setup" : "Book Bulk Pickup"}
              </button>
            </form>
          </div>

          <div className="card">
            <div className="between" style={{ marginBottom: 10 }}>
              <div>
                <h3 className="card-title">Green Points & Rewards</h3>
                <p className="card-sub">Earn +25 pts for every verified overflow report & drive participation.</p>
              </div>
              <span className="badge green tabular" style={{ fontSize: 15, padding: "6px 12px" }}>
                {state.session?.residentPhone ? `${greenData.totalPoints || 0} pts` : `${greenData.totalAwarded || 0} total pts`}
              </span>
            </div>
            {(greenData.leaderboard || []).length === 0 ? (
              <div className="help">No rewards awarded yet. Verified reports automatically earn points!</div>
            ) : (
              <div className="stack-sm">
                {greenData.leaderboard.slice(0, 5).map((row, idx) => (
                  <div key={row.resident} className="between" style={{ padding: "6px 10px", borderRadius: 8, background: "var(--surface-muted)" }}>
                    <span><strong>#{idx + 1}</strong> · {row.resident}</span>
                    <span className="badge green tabular">{row.points} pts</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {bulkPickups.length > 0 && (
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Recent Bulk Pickup Bookings</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>ID</th><th>Item</th><th>Area</th><th>Date</th><th>Status</th></tr></thead>
              <tbody>
                {bulkPickups.map((b) => (
                  <tr key={b.id}>
                    <td className="tabular"><strong>{b.id}</strong><div className="help">{fmtAgo(b.createdAt, nowMs)}</div></td>
                    <td><strong>{b.itemType}</strong><div className="help">{b.description}</div></td>
                    <td>{state.areas.find((a) => a.id === b.areaId)?.name || b.areaId}</td>
                    <td className="tabular">{b.preferredDate}</td>
                    <td><span className={`badge ${b.status === "Completed" ? "green" : b.status === "Scheduled" ? "blue" : b.status === "Rejected" ? "red" : "amber"}`}>{b.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
