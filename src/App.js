import { useEffect, useMemo, useState, useCallback } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import "./App.css";

const API = process.env.REACT_APP_API_BASE_URL || "https://rescue-management-backend.onrender.com/api";
const SOCKET = process.env.REACT_APP_SOCKET_URL || "https://rescue-management-backend.onrender.com";
const STATUS_ORDER = ["pending", "assigned", "accepted", "completed"];
const EMERGENCY_COLORS = {
  Flood: "#38bdf8", Fire: "#ef4444", Earthquake: "#f59e0b",
  Accident: "#f97316", Medical: "#a78bfa", "Voice Emergency": "#ec4899",
};
const STATUS_COLORS = {
  pending: "#f59e0b", assigned: "#38bdf8", accepted: "#22c55e", completed: "#64748b",
};
const STATUS_BG = {
  pending: "#78350f", assigned: "#0c4a6e", accepted: "#14532d", completed: "#1e293b",
};

// ─── Bar Chart ───────────────────────────────────────────────
function BarChart({ data, colorMap, title }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  return (
    <div className="chart">
      <h3 className="chartTitle">{title}</h3>
      {data.length === 0 && <p className="empty">No data yet</p>}
      {data.map((item) => (
        <div key={item.label} className="barRow">
          <span className="barLabel">{item.label}</span>
          <div className="barTrack">
            <div className="barFill" style={{ width: `${(item.count / max) * 100}%`, backgroundColor: colorMap?.[item.label] || "#2563eb" }} />
          </div>
          <span className="barCount">{item.count}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Heat Grid ───────────────────────────────────────────────
function HeatGrid({ points }) {
  const grid = useMemo(() => {
    const map = {};
    (points || []).forEach((p) => {
      const key = `${Number(p.latitude).toFixed(1)},${Number(p.longitude).toFixed(1)}`;
      map[key] = (map[key] || 0) + 1;
    });
    return Object.entries(map).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, 20);
  }, [points]);
  const max = Math.max(...grid.map((g) => g.count), 1);
  return (
    <div className="heatGrid">
      {grid.length === 0 && <p className="empty">No heatmap data yet</p>}
      {grid.map((cell) => (
        <div key={cell.key} className="heatCell" style={{ backgroundColor: `rgba(239,68,68,${0.15 + (cell.count / max) * 0.85})` }}>
          <span className="heatCoord">{cell.key}</span>
          <span className="heatCount">{cell.count}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Resource Tracker ────────────────────────────────────────
function ResourceTracker({ sos }) {
  const r = useMemo(() => {
    const pending = sos.filter((s) => s.status === "pending").length;
    const active = sos.filter((s) => ["assigned", "accepted"].includes(s.status)).length;
    const completed = sos.filter((s) => s.status === "completed").length;
    const total = sos.length;
    const responseRate = total ? Math.round((completed / total) * 100) : 0;
    const byType = {};
    sos.forEach((s) => { byType[s.emergencyType] = (byType[s.emergencyType] || 0) + 1; });
    const topType = Object.entries(byType).sort((a, b) => b[1] - a[1])[0];
    return { pending, active, completed, responseRate, topType };
  }, [sos]);
  return (
    <div className="panel">
      <h2>Resource Tracking</h2>
      <div className="resourceGrid">
        <div className="resourceCard" style={{ borderColor: "#f59e0b" }}><span className="resourceIcon">⏳</span><strong>{r.pending}</strong><span>Awaiting Response</span></div>
        <div className="resourceCard" style={{ borderColor: "#38bdf8" }}><span className="resourceIcon">🚑</span><strong>{r.active}</strong><span>Teams Deployed</span></div>
        <div className="resourceCard" style={{ borderColor: "#22c55e" }}><span className="resourceIcon">✅</span><strong>{r.completed}</strong><span>Rescued</span></div>
        <div className="resourceCard" style={{ borderColor: "#a78bfa" }}><span className="resourceIcon">📊</span><strong>{r.responseRate}%</strong><span>Resolution Rate</span></div>
      </div>
      {r.topType && <p className="resourceNote">Most frequent: <strong>{r.topType[0]}</strong> ({r.topType[1]} cases)</p>}
    </div>
  );
}

// ─── Rescue Team Monitor ─────────────────────────────────────
function RescueTeamMonitor({ teams, sos, onRefresh }) {
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [statusLoading, setStatusLoading] = useState("");

  const teamStats = useMemo(() => teams.map((team) => {
    const assigned = sos.filter((s) => s.assignedRescueTeamName === team.name && s.status === "assigned");
    const accepted = sos.filter((s) => s.assignedRescueTeamName === team.name && s.status === "accepted");
    const completed = sos.filter((s) => s.assignedRescueTeamName === team.name && s.status === "completed");
    const allCases = sos.filter((s) => s.assignedRescueTeamName === team.name);
    return { ...team, assigned, accepted, completed, allCases, activeCases: [...assigned, ...accepted] };
  }), [teams, sos]);

  const changeStatus = async (sosId, status, teamName = "") => {
    try {
      setStatusLoading(sosId + status);
      await axios.patch(`${API}/sos/${sosId}/status`, {
        status,
        assignedRescueTeamName: teamName,
        note: `Status changed to ${status} by admin`,
      });
      await onRefresh();
    } catch (e) {
      alert(e?.response?.data?.message || "Failed");
    } finally {
      setStatusLoading("");
    }
  };

  const selected = selectedTeam ? teamStats.find((t) => t._id === selectedTeam) : null;

  return (
    <div className="panel">
      <h2>🛡 Rescue Team Monitor</h2>

      {teamStats.length === 0 && <p className="empty">No rescue teams yet. Go to <strong>⚙️ Manage</strong> tab to add rescue teams.</p>}

      {/* Team Cards Grid */}
      <div className="teamGrid">
        {teamStats.map((team) => (
          <div
            key={team._id}
            className={`teamCard ${selectedTeam === team._id ? "teamCardSelected" : ""}`}
            onClick={() => setSelectedTeam(selectedTeam === team._id ? null : team._id)}
            style={{ cursor: "pointer" }}
          >
            <div className="teamHeader">
              <span className="teamName">{team.name}</span>
              <span className={`teamStatus ${team.activeCases.length > 0 ? "teamBusy" : "teamFree"}`}>
                {team.activeCases.length > 0 ? "🔴 On Mission" : "🟢 Available"}
              </span>
            </div>
            <p className="teamEmail">{team.email}</p>
            <div className="teamStats">
              <span>📋 Assigned: <strong>{team.assigned.length}</strong></span>
              <span>✅ Accepted: <strong>{team.accepted.length}</strong></span>
              <span>🏁 Completed: <strong>{team.completed.length}</strong></span>
            </div>
            {team.activeCases.map((c) => (
              <div key={c._id} className="missionChip">
                🚨 {c.emergencyType} — {c.status} — {c.userId?.name || "Unknown"}
              </div>
            ))}
            <p style={{ fontSize: 11, color: "#64748b", marginTop: 8 }}>
              {selectedTeam === team._id ? "▲ Hide details" : "▼ View all cases"}
            </p>
          </div>
        ))}
      </div>

      {/* Selected Team Detail View */}
      {selected && (
        <div className="panel" style={{ marginTop: 20, borderLeft: "3px solid #22c55e" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h3 style={{ margin: 0, color: "#22c55e" }}>🛡 {selected.name} — Full Case History</h3>
            <span style={{ fontSize: 12, color: "#64748b" }}>{selected.allCases.length} total cases</span>
          </div>

          {selected.allCases.length === 0 && <p className="empty">No cases assigned to this team yet.</p>}

          {/* Active Cases */}
          {selected.activeCases.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <p style={{ color: "#f59e0b", fontWeight: 700, fontSize: 12, textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>
                🟡 Active Cases ({selected.activeCases.length})
              </p>
              {selected.activeCases.map((c) => (
                <div key={c._id} className="caseCard" style={{ marginBottom: 10 }}>
                  <div className="caseBasic" style={{ marginBottom: 8 }}>
                    <span style={{ color: STATUS_COLORS[c.status], fontWeight: 700 }}>
                      {c.emergencyType === "Fire" ? "🔥" : c.emergencyType === "Flood" ? "🌊" :
                        c.emergencyType === "Earthquake" ? "🌍" : c.emergencyType === "Accident" ? "🚗" : "🚨"} {c.emergencyType}
                    </span>
                    <span className="status" style={{ backgroundColor: STATUS_BG[c.status], color: STATUS_COLORS[c.status] }}>{c.status}</span>
                  </div>
                  <div className="detailGrid" style={{ marginBottom: 8 }}>
                    <div><span className="detailLabel">Victim</span><span className="detailVal">{c.userId?.name || "Unknown"}</span></div>
                    <div><span className="detailLabel">Location</span><span className="detailVal">{c.latitude?.toFixed(4)}, {c.longitude?.toFixed(4)}</span></div>
                    <div><span className="detailLabel">Time</span><span className="detailVal">{new Date(c.createdAt).toLocaleString()}</span></div>
                    {c.notes && <div><span className="detailLabel">Notes</span><span className="detailVal">{c.notes}</span></div>}
                  </div>
                  {/* Status History */}
                  {c.statusHistory?.length > 0 && (
                    <div className="historySection" style={{ marginBottom: 8 }}>
                      {c.statusHistory.map((h, i) => (
                        <div key={i} className="historyRow">
                          <span className="historyStatus" style={{ color: STATUS_COLORS[h.status] }}>{h.status}</span>
                          <span className="historyNote">{h.note}</span>
                          <span className="historyBy">by {h.updatedBy}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Admin Actions */}
                  <div className="actionRow" style={{ marginTop: 8 }}>
                    <button
                      disabled={statusLoading === c._id + "completed" || c.status === "completed"}
                      onClick={() => changeStatus(c._id, "completed", selected.name)}
                      style={{ background: "#16a34a", fontSize: 12, padding: "6px 14px" }}
                    >
                      {statusLoading === c._id + "completed" ? "..." : "✅ Mark Complete"}
                    </button>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${c.latitude},${c.longitude}`}
                      target="_blank" rel="noreferrer" className="mapsLink"
                      style={{ fontSize: 12 }}
                    >
                      🗺 Maps
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Completed Cases */}
          {selected.completed.length > 0 && (
            <div>
              <p style={{ color: "#64748b", fontWeight: 700, fontSize: 12, textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>
                ✅ Completed Cases ({selected.completed.length})
              </p>
              {selected.completed.map((c) => (
                <div key={c._id} style={{ backgroundColor: "#0f172a", borderRadius: 10, padding: 12, marginBottom: 8, opacity: 0.8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#94a3b8", fontWeight: 700 }}>
                      {c.emergencyType === "Fire" ? "🔥" : c.emergencyType === "Flood" ? "🌊" :
                        c.emergencyType === "Earthquake" ? "🌍" : c.emergencyType === "Accident" ? "🚗" : "🚨"} {c.emergencyType}
                    </span>
                    <span style={{ fontSize: 11, color: "#64748b" }}>✅ {new Date(c.updatedAt).toLocaleString()}</span>
                  </div>
                  <div style={{ display: "flex", gap: 20, marginTop: 6, fontSize: 12, color: "#64748b" }}>
                    <span>👤 {c.userId?.name || "Unknown"}</span>
                    <span>📍 {c.latitude?.toFixed(4)}, {c.longitude?.toFixed(4)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Cases Manager ───────────────────────────────────────────
function CasesManager({ sos, teams, liveLocations, onRefresh }) {
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [search, setSearch] = useState("");
  const [assigningId, setAssigningId] = useState("");
  const [selectedTeam, setSelectedTeam] = useState({});
  const [statusLoading, setStatusLoading] = useState("");
  const [expanded, setExpanded] = useState(null);

  const emergencyTypes = [...new Set(sos.map((s) => s.emergencyType))];

  const filtered = sos.filter((item) => {
    const matchStatus = filterStatus === "all" || item.status === filterStatus;
    const matchType = filterType === "all" || item.emergencyType === filterType;
    const matchSearch = !search ||
      item.userId?.name?.toLowerCase().includes(search.toLowerCase()) ||
      item.emergencyType?.toLowerCase().includes(search.toLowerCase()) ||
      item.assignedRescueTeamName?.toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchType && matchSearch;
  });

  const assignTeam = async (sosId) => {
    const teamName = selectedTeam[sosId];
    if (!teamName) { alert("Please select a team first"); return; }
    try {
      setAssigningId(sosId);
      await axios.patch(`${API}/sos/${sosId}/status`, {
        status: "assigned",
        assignedRescueTeamName: teamName,
        note: `Assigned to ${teamName} by admin`,
      });
      onRefresh();
    } catch (e) {
      alert(e?.response?.data?.message || "Failed to assign");
    } finally {
      setAssigningId("");
    }
  };

  const changeStatus = async (sosId, status, teamName = "") => {
    try {
      setStatusLoading(sosId + status);
      await axios.patch(`${API}/sos/${sosId}/status`, {
        status,
        assignedRescueTeamName: teamName,
        note: `Status changed to ${status} by admin`,
      });
      await onRefresh();
    } catch (e) {
      console.error("changeStatus failed:", e?.response?.status, e?.response?.data);
      alert(e?.response?.data?.message || `Failed: ${e?.message}`);
    } finally {
      setStatusLoading("");
    }
  };

  const counts = STATUS_ORDER.reduce((acc, s) => {
    acc[s] = sos.filter((i) => i.status === s).length;
    return acc;
  }, {});

  return (
    <div>
      {/* Summary Bar */}
      <div className="casesSummary">
        <button className={`summaryBtn ${filterStatus === "all" ? "summaryActive" : ""}`} onClick={() => setFilterStatus("all")}>
          All <span>{sos.length}</span>
        </button>
        {STATUS_ORDER.map((s) => (
          <button key={s} className={`summaryBtn ${filterStatus === s ? "summaryActive" : ""}`}
            style={{ borderColor: filterStatus === s ? STATUS_COLORS[s] : "transparent" }}
            onClick={() => setFilterStatus(filterStatus === s ? "all" : s)}>
            <span style={{ color: STATUS_COLORS[s] }}>{s.charAt(0).toUpperCase() + s.slice(1)}</span>
            <span style={{ color: STATUS_COLORS[s] }}>{counts[s] || 0}</span>
          </button>
        ))}
      </div>

      {/* Filters Row */}
      <div className="casesFilters">
        <input
          className="searchInput"
          placeholder="🔍  Search victim, type, team..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="filterSelect" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
          <option value="all">All Types</option>
          {emergencyTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <button className="refreshCasesBtn" onClick={onRefresh}>↻ Refresh</button>
      </div>

      {/* Cases Count */}
      <p className="casesCount">Showing {filtered.length} of {sos.length} cases</p>

      {/* Cards */}
      <div className="cardContainer">
        {filtered.length === 0 && <p className="empty" style={{ padding: 20 }}>No cases match your filter.</p>}
        {filtered.map((item) => {
          const isExpanded = expanded === item._id;
          const live = liveLocations[item._id];
          const teamName = item.assignedRescueTeamName;

          return (
            <div className={`caseCard ${item.status === "pending" ? "casePending" : ""}`} key={item._id}>
              {/* Header */}
              <div className="caseHeader" onClick={() => setExpanded(isExpanded ? null : item._id)} style={{ cursor: "pointer" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="caseIcon">
                    {item.emergencyType === "Fire" ? "🔥" : item.emergencyType === "Flood" ? "🌊" :
                      item.emergencyType === "Earthquake" ? "🌍" : item.emergencyType === "Accident" ? "🚗" : "🚨"}
                  </span>
                  <div>
                    <h3 style={{ margin: 0 }}>{item.emergencyType}</h3>
                    <span style={{ fontSize: 12, color: "#64748b" }}>{new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {live && <span className="livePing">● LIVE</span>}
                  <span className="status" style={{ backgroundColor: STATUS_BG[item.status], color: STATUS_COLORS[item.status] }}>
                    {item.status}
                  </span>
                  <span style={{ color: "#64748b" }}>{isExpanded ? "▲" : "▼"}</span>
                </div>
              </div>

              {/* Always visible info */}
              <div className="caseBasic">
                <span>👤 {item.userId?.name || "Unknown"}</span>
                <span>📍 {item.latitude?.toFixed(4)}, {item.longitude?.toFixed(4)}</span>
                <span>🚑 {teamName || <em style={{ color: "#64748b" }}>Unassigned</em>}</span>
              </div>

              {/* Expanded details */}
              {isExpanded && (
                <div className="caseDetails">
                  <div className="detailGrid">
                    <div><span className="detailLabel">Email</span><span className="detailVal">{item.userId?.email || "-"}</span></div>
                    <div><span className="detailLabel">Notes</span><span className="detailVal">{item.notes || "—"}</span></div>
                    <div><span className="detailLabel">Voice Emergency</span><span className="detailVal">{item.voiceEmergency ? "Yes" : "No"}</span></div>
                    {live && (
                      <div><span className="detailLabel" style={{ color: "#22c55e" }}>Live Location</span>
                        <span className="detailVal" style={{ color: "#22c55e" }}>{live.latitude?.toFixed(5)}, {live.longitude?.toFixed(5)}</span>
                      </div>
                    )}
                  </div>

                  {item.imageUrl && (
                    <a href={item.imageUrl} target="_blank" rel="noreferrer" className="imageLink">📷 View Emergency Image</a>
                  )}

                  {/* Status History */}
                  {item.statusHistory?.length > 0 && (
                    <div className="historySection">
                      <p className="detailLabel" style={{ marginBottom: 6 }}>Status History</p>
                      {item.statusHistory.map((h, i) => (
                        <div key={i} className="historyRow">
                          <span className="historyStatus" style={{ color: STATUS_COLORS[h.status] }}>{h.status}</span>
                          <span className="historyNote">{h.note}</span>
                          <span className="historyBy">by {h.updatedBy}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Team Assignment */}
                  {item.status !== "completed" && (
                    <div className="assignSection">
                      <p className="detailLabel">Assign / Reassign Team</p>
                      <div className="assignRow">
                        <select
                          className="teamSelect"
                          value={selectedTeam[item._id] || teamName || ""}
                          onChange={(e) => setSelectedTeam((p) => ({ ...p, [item._id]: e.target.value }))}
                        >
                          <option value="">— Select Team —</option>
                          {teams.map((t) => (
                            <option key={t._id} value={t.name}>
                              {t.name} {t.activeCount > 0 ? `(On Mission: ${t.activeCount})` : "(Available)"}
                            </option>
                          ))}
                        </select>
                        <button
                          className="assignBtn"
                          disabled={assigningId === item._id}
                          onClick={() => assignTeam(item._id)}
                        >
                          {assigningId === item._id ? "Assigning..." : "Assign Team"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Status Actions */}
                  {item.status !== "completed" && (
                    <div className="actionRow" style={{ marginTop: 12 }}>
                      {["accepted", "completed"].map((s) => (
                        <button
                          key={s}
                          disabled={statusLoading === item._id + s || item.status === s}
                          onClick={() => changeStatus(item._id, s, item.assignedRescueTeamName)}
                          style={{ background: s === "completed" ? "#16a34a" : "#2563eb" }}
                        >
                          {statusLoading === item._id + s ? "..." : s === "completed" ? "✅ Mark Complete" : "✔ Mark Accepted"}
                        </button>
                      ))}
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${item.latitude},${item.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mapsLink"
                      >
                        🗺 Open in Maps
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Emergency Icon helper ───────────────────────────────────
const E_ICON = { Fire:"🔥", Flood:"🌊", Earthquake:"🌍", Accident:"🚗", Medical:"🩺", "Voice Emergency":"🎙️" };

// ─── User Detail Drawer ──────────────────────────────────────
function UserDetailDrawer({ user, allSOS, onClose, onDelete, onStatusChange }) {
  const userSOS = allSOS.filter((s) => s.userId?._id === user._id || s.userId === user._id);
  const [statusLoading, setStatusLoading] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  const roleBadge = { user: "#38bdf8", rescue: "#22c55e", admin: "#a78bfa" };
  const color = roleBadge[user.role] || "#64748b";

  const filtered = filterStatus === "all" ? userSOS : userSOS.filter((s) => s.status === filterStatus);

  const doStatusChange = async (sosId, status) => {
    try {
      setStatusLoading(sosId + status);
      await axios.patch(`${API}/sos/${sosId}/status`, { status, note: `Changed to ${status} by admin` });
      onStatusChange();
    } catch (e) { alert(e?.response?.data?.message || "Failed"); }
    finally { setStatusLoading(""); }
  };

  const stats = {
    total: userSOS.length,
    pending: userSOS.filter(s => s.status === "pending").length,
    active: userSOS.filter(s => ["assigned","accepted"].includes(s.status)).length,
    completed: userSOS.filter(s => s.status === "completed").length,
  };

  return (
    <div className="drawerOverlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        {/* Drawer Header */}
        <div className="drawerHeader">
          <div className="drawerAvatar" style={{ background: `linear-gradient(135deg, ${color}44, ${color}22)`, borderColor: color }}>
            {user.name?.charAt(0).toUpperCase()}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 className="drawerName">{user.name}</h2>
              <span className="rolePill" style={{ backgroundColor: color + "22", color, border: `1px solid ${color}44` }}>{user.role}</span>
            </div>
            <p className="drawerEmail">{user.email}</p>
            <p className="drawerMeta">Joined: {new Date(user.createdAt).toLocaleDateString("en-IN", { day:"numeric", month:"short", year:"numeric" })}</p>
          </div>
          <button className="drawerClose" onClick={onClose}>✕</button>
        </div>

        {/* Mini Stats */}
        <div className="drawerStats">
          {[
            { label: "Total SOS",  val: stats.total,     color: "#a78bfa" },
            { label: "Pending",    val: stats.pending,   color: "#f59e0b" },
            { label: "Active",     val: stats.active,    color: "#38bdf8" },
            { label: "Completed",  val: stats.completed, color: "#22c55e" },
          ].map((s) => (
            <div key={s.label} className="drawerStatBox" style={{ borderColor: s.color + "44" }}>
              <strong style={{ color: s.color }}>{s.val}</strong>
              <span>{s.label}</span>
            </div>
          ))}
        </div>

        {/* Medical Profile */}
        {user.medicalProfile && (user.medicalProfile.bloodGroup || user.medicalProfile.allergies || user.medicalProfile.conditions) && (
          <div className="drawerSection">
            <p className="drawerSectionTitle">🩺 Medical Profile</p>
            <div className="drawerMedGrid">
              {user.medicalProfile.bloodGroup   && <div><span className="detailLabel">Blood Group</span><span className="detailVal">🩸 {user.medicalProfile.bloodGroup}</span></div>}
              {user.medicalProfile.allergies    && <div><span className="detailLabel">Allergies</span><span className="detailVal">⚠️ {user.medicalProfile.allergies}</span></div>}
              {user.medicalProfile.conditions   && <div><span className="detailLabel">Conditions</span><span className="detailVal">💊 {user.medicalProfile.conditions}</span></div>}
              {user.medicalProfile.medications  && <div><span className="detailLabel">Medications</span><span className="detailVal">💉 {user.medicalProfile.medications}</span></div>}
            </div>
          </div>
        )}

        {/* Emergency Contacts */}
        {user.emergencyContacts?.length > 0 && (
          <div className="drawerSection">
            <p className="drawerSectionTitle">📞 Emergency Contacts</p>
            {user.emergencyContacts.map((c, i) => (
              <div key={i} className="drawerContact">
                <span>👤 {c.name}</span>
                <a href={`tel:${c.phone}`} style={{ color: "#38bdf8", textDecoration: "none", fontWeight: 600 }}>📱 {c.phone}</a>
              </div>
            ))}
          </div>
        )}

        {/* SOS History */}
        <div className="drawerSection">
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom: 12, flexWrap:"wrap", gap: 8 }}>
            <p className="drawerSectionTitle" style={{ margin: 0 }}>🚨 SOS History ({userSOS.length})</p>
            <div style={{ display:"flex", gap: 6, flexWrap:"wrap" }}>
              {["all", ...STATUS_ORDER].map((s) => (
                <button key={s}
                  onClick={() => setFilterStatus(s)}
                  className={`filterBtn ${filterStatus === s ? "filterBtnActive" : ""}`}
                  style={{ padding: "4px 10px", fontSize: 11, ...(filterStatus === s && s !== "all" ? { background: STATUS_COLORS[s] + "33", borderColor: STATUS_COLORS[s], color: STATUS_COLORS[s] } : {}) }}
                >
                  {s === "all" ? `All (${userSOS.length})` : `${s} (${userSOS.filter(x => x.status === s).length})`}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 && <p className="empty">No SOS records found.</p>}

          <div className="sosTimeline">
            {filtered.map((sos, idx) => (
              <div key={sos._id} className="sosTimelineItem">
                {/* Timeline dot + line */}
                <div className="timelineDotWrap">
                  <div className="timelineDot" style={{ background: STATUS_COLORS[sos.status] || "#64748b", boxShadow: `0 0 8px ${STATUS_COLORS[sos.status]}66` }} />
                  {idx < filtered.length - 1 && <div className="timelineLine" />}
                </div>

                <div className="sosCard">
                  {/* SOS Header */}
                  <div className="sosCardHeader">
                    <span className="sosCardType">{E_ICON[sos.emergencyType] || "🚨"} {sos.emergencyType}</span>
                    <span className="status" style={{ backgroundColor: STATUS_BG[sos.status], color: STATUS_COLORS[sos.status] }}>{sos.status}</span>
                  </div>

                  {/* SOS Details */}
                  <div className="sosCardDetails">
                    <span>📅 {new Date(sos.createdAt).toLocaleString("en-IN")}</span>
                    <span>📍 {sos.latitude?.toFixed(4)}, {sos.longitude?.toFixed(4)}</span>
                    {sos.assignedRescueTeamName && <span>🛡 {sos.assignedRescueTeamName}</span>}
                    {sos.notes && <span>📝 {sos.notes}</span>}
                    {sos.voiceEmergency && <span style={{ color:"#ec4899" }}>🎙️ Voice Emergency</span>}
                    {sos.isFalseAlarm && <span style={{ color:"#94a3b8" }}>⚠️ False Alarm</span>}
                  </div>

                  {/* Status History Timeline */}
                  {sos.statusHistory?.length > 0 && (
                    <div className="statusTimeline">
                      {sos.statusHistory.map((h, i) => (
                        <div key={i} className="statusTimelineRow">
                          <span className="statusDot" style={{ background: STATUS_COLORS[h.status] || "#64748b" }} />
                          <span style={{ color: STATUS_COLORS[h.status], fontWeight: 700, fontSize: 11, minWidth: 65 }}>{h.status}</span>
                          <span style={{ color: "#94a3b8", fontSize: 11, flex: 1 }}>{h.note}</span>
                          <span style={{ color: "#475569", fontSize: 10, whiteSpace:"nowrap" }}>{new Date(h.updatedAt).toLocaleTimeString("en-IN", { hour:"2-digit", minute:"2-digit" })}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="sosCardActions">
                    <a href={`https://www.google.com/maps?q=${sos.latitude},${sos.longitude}`} target="_blank" rel="noreferrer" className="mapsLink" style={{ fontSize: 12, padding:"5px 10px" }}>🗺 Map</a>
                    {sos.imageUrl && <a href={sos.imageUrl} target="_blank" rel="noreferrer" className="imageLink" style={{ fontSize: 12, padding:"5px 10px", marginBottom: 0 }}>📷 Photo</a>}
                    {sos.status !== "completed" && (
                      <button
                        disabled={statusLoading === sos._id + "completed"}
                        onClick={() => doStatusChange(sos._id, "completed")}
                        style={{ background:"#16a34a", color:"#fff", border:"none", borderRadius: 8, padding:"5px 12px", fontSize: 12, fontWeight: 700, cursor:"pointer", opacity: statusLoading === sos._id + "completed" ? 0.5 : 1 }}
                      >
                        {statusLoading === sos._id + "completed" ? "..." : "✅ Complete"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Delete User */}
        <div style={{ padding: "0 0 8px", borderTop: "1px solid rgba(239,68,68,0.15)", paddingTop: 16, marginTop: 8 }}>
          <button className="deleteBtn" style={{ width:"100%", padding:"10px" }}
            onClick={() => { if(window.confirm(`Delete "${user.name}"?`)) onDelete(user._id, user.name); }}>
            🗑 Delete This Account
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── User Management ─────────────────────────────────────────
function UserManagement({ onTeamsChange, allSOS }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(""); // eslint-disable-line no-unused-vars
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "rescue" });
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const roleBadge = { user: "#38bdf8", rescue: "#22c55e", admin: "#a78bfa" };

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API}/auth/users`);
      setUsers(res.data || []);
    } catch (e) { console.log(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchUsers(); }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.name || !form.email || !form.password) { setMsg({ text: "All fields required", ok: false }); return; }
    try {
      setSubmitting(true);
      setMsg({ text: "", ok: false });
      await axios.post(`${API}/auth/register`, form);
      setMsg({ text: `"${form.name}" created!`, ok: true });
      setForm({ name: "", email: "", password: "", role: "rescue" });
      fetchUsers(); onTeamsChange();
    } catch (e) {
      setMsg({ text: e?.response?.data?.message || "Failed", ok: false });
    } finally { setSubmitting(false); }
  };

  const handleDelete = async (id, name) => {
    try {
      setDeleting(id);
      await axios.delete(`${API}/auth/users/${id}`);
      setSelectedUser(null);
      fetchUsers(); onTeamsChange();
    } catch (e) { alert("Failed to delete"); }
    finally { setDeleting(""); }
  };

  const filtered = users
    .filter((u) => filter === "all" || u.role === filter)
    .filter((u) => !search || u.name.toLowerCase().includes(search.toLowerCase()) || u.email.toLowerCase().includes(search.toLowerCase()));

  return (
    <div>
      {/* Add Account Form */}
      <div className="panel">
        <h2>➕ Add New Account</h2>
        <form className="manageForm" onSubmit={handleAdd}>
          <div className="formRow">
            <input placeholder="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <input placeholder="Password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="user">User</option>
              <option value="rescue">Rescue Team</option>
              <option value="admin">Admin</option>
            </select>
            <button type="submit" disabled={submitting}>{submitting ? "Adding..." : "Add Account"}</button>
          </div>
        </form>
        {msg.text && <p className={msg.ok ? "successMsg" : "errorMsg"}>{msg.ok ? "✅" : "❌"} {msg.text}</p>}
      </div>

      {/* Users List */}
      <div className="panel">
        <div className="manageHeader">
          <h2>👥 All Accounts ({users.length})</h2>
          <div style={{ display:"flex", gap: 8, flexWrap:"wrap", alignItems:"center" }}>
            <input
              className="searchInput" style={{ minWidth: 180, flex: "unset" }}
              placeholder="🔍 Search name / email"
              value={search} onChange={(e) => setSearch(e.target.value)}
            />
            <div className="filterRow">
              {["all", "user", "rescue", "admin"].map((r) => (
                <button key={r} className={`filterBtn ${filter === r ? "filterBtnActive" : ""}`} onClick={() => setFilter(r)}>
                  {r === "all" ? "All" : r.charAt(0).toUpperCase() + r.slice(1)}
                  <span style={{ marginLeft: 4, opacity: 0.7 }}>({r === "all" ? users.length : users.filter((u) => u.role === r).length})</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? <p className="loading">Loading...</p> : (
          <div className="userCardsGrid">
            {filtered.length === 0 && <p className="empty">No accounts found.</p>}
            {filtered.map((u) => {
              const uSOS = allSOS.filter((s) => s.userId?._id === u._id || s.userId === u._id);
              const pending = uSOS.filter(s => s.status === "pending").length;
              const color = roleBadge[u.role] || "#64748b";
              return (
                <div key={u._id} className="userCard" onClick={() => setSelectedUser(u)} style={{ borderColor: color + "33", cursor:"pointer" }}>
                  <div className="userCardTop">
                    <div className="userCardAvatar" style={{ background: color + "22", color, borderColor: color + "55" }}>
                      {u.name?.charAt(0).toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="userCardName">{u.name}</div>
                      <div className="userCardEmail">{u.email}</div>
                    </div>
                    <span className="rolePill" style={{ backgroundColor: color + "22", color, border:`1px solid ${color}44`, flexShrink: 0 }}>{u.role}</span>
                  </div>
                  <div className="userCardStats">
                    <span style={{ color: "#a78bfa" }}>📡 {uSOS.length} SOS</span>
                    {pending > 0 && <span style={{ color: "#f59e0b", fontWeight: 700 }}>⏳ {pending} pending</span>}
                    <span style={{ color: "#22c55e" }}>✅ {uSOS.filter(s=>s.status==="completed").length} resolved</span>
                  </div>
                  <div className="userCardFooter">
                    <span style={{ color:"#475569", fontSize: 11 }}>Joined {new Date(u.createdAt).toLocaleDateString("en-IN")}</span>
                    <span style={{ color: color, fontSize: 12, fontWeight: 600 }}>View Details →</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* User Detail Drawer */}
      {selectedUser && (
        <UserDetailDrawer
          user={selectedUser}
          allSOS={allSOS}
          onClose={() => setSelectedUser(null)}
          onDelete={handleDelete}
          onStatusChange={() => { onTeamsChange(); }}
        />
      )}
    </div>
  );
}

// ─── Main App ────────────────────────────────────────────────
export default function App() {
  const [sos, setSOS] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [liveLocations, setLiveLocations] = useState({});

  const fetchDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [sosRes, analyticsRes, teamsRes] = await Promise.all([
        axios.get(`${API}/sos/all`),
        axios.get(`${API}/sos/analytics/summary`),
        axios.get(`${API}/rescue/teams`),
      ]);
      setSOS(sosRes.data || []);
      setAnalytics(analyticsRes.data || null);
      setTeams(teamsRes.data || []);
    } catch (e) {
      console.log("fetchDashboard error:", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchDashboard();
    const interval = setInterval(() => fetchDashboard(true), 10000);
    const socket = io(SOCKET, { transports: ["websocket"] });
    socket.on("sosCreated", (n) => setSOS((p) => [n, ...p]));
    socket.on("sosUpdated", (u) => setSOS((p) => p.map((i) => (i._id === u._id ? u : i))));
    socket.on("sosStatusUpdated", (u) => setSOS((p) => p.map((i) => (i._id === u._id ? u : i))));
    socket.on("rescueLocationUpdated", (d) => setLiveLocations((p) => ({ ...p, [d.sosId]: d })));
    return () => { clearInterval(interval); socket.disconnect(); };
  }, [fetchDashboard]);

  const statusData = STATUS_ORDER.map((s) => ({ label: s, count: (analytics?.statusCounts || []).find((x) => x.status === s)?.count || 0 }));
  const typeData = (analytics?.emergencyTypeCounts || []).map((x) => ({ label: x.type, count: x.count }));
  const TABS = [
    { id: "overview",   label: "📊 Overview" },
    { id: "heatmap",   label: "🔥 Heatmap" },
    { id: "teams",     label: "🛡 Teams" },
    { id: "resources", label: "📦 Resources" },
    { id: "cases",     label: "🚨 Cases", badge: sos.filter(s => s.status === "pending").length },
    { id: "manage",    label: "⚙️ Manage" },
  ];

  return (
    <div className="dashboard">
      <header className="hero">
        <div>
          <h1>🚨 Rescue Command Center</h1>
          <p>Live operations · Heatmaps · Team monitoring · Resource tracking</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <div style={{ textAlign: "right", fontSize: 12, color: "#64748b" }}>
            <div style={{ color: "#a5b4fc", fontWeight: 600 }}>{new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</div>
            <div>Admin Panel</div>
          </div>
          <div className="liveIndicator"><span className="liveDot" />LIVE</div>
        </div>
      </header>

      <section className="statGrid">
        <div className="statCard" style={{ borderColor: "rgba(99,102,241,0.3)" }}>
          <span>📡 Total SOS</span>
          <strong style={{ background: "linear-gradient(135deg,#6366f1,#8b5cf6)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>{analytics?.totalSOS || 0}</strong>
        </div>
        <div className="statCard" style={{ borderColor: "rgba(56,189,248,0.3)" }}>
          <span style={{ color: "#38bdf8" }}>⚡ Last 24h</span>
          <strong style={{ color: "#38bdf8" }}>{analytics?.recentSOS || 0}</strong>
        </div>
        {STATUS_ORDER.map((s) => (
          <div className="statCard" key={s} style={{ borderColor: STATUS_COLORS[s] + "44" }}>
            <span style={{ color: STATUS_COLORS[s] }}>{s.toUpperCase()}</span>
            <strong style={{ color: STATUS_COLORS[s] }}>{statusData.find((x) => x.label === s)?.count || 0}</strong>
          </div>
        ))}
        <div className="statCard" style={{ borderColor: "rgba(167,139,250,0.3)" }}>
          <span style={{ color: "#a78bfa" }}>🛡 Teams</span>
          <strong style={{ color: "#a78bfa" }}>{teams.length}</strong>
        </div>
      </section>

      <nav className="tabNav">
        {TABS.map((t) => (
          <button key={t.id} className={`tabBtn ${activeTab === t.id ? "tabBtnActive" : ""}`} onClick={() => setActiveTab(t.id)}
            style={{ position: "relative" }}>
            {t.label}
            {t.badge > 0 && (
              <span style={{ position: "absolute", top: 4, right: 6, background: "#ef4444", color: "#fff", fontSize: 9, fontWeight: 800, borderRadius: 999, padding: "1px 5px", lineHeight: "14px" }}>{t.badge}</span>
            )}
          </button>
        ))}
      </nav>

      {activeTab === "overview" && (
        <section className="twoCol">
          <BarChart data={statusData} colorMap={STATUS_COLORS} title="SOS by Status" />
          <BarChart data={typeData} colorMap={EMERGENCY_COLORS} title="Emergency Types" />
        </section>
      )}

      {activeTab === "heatmap" && (
        <div className="panel">
          <h2>🔥 Live Heatmap — SOS Hotspots</h2>
          <p className="heatNote">Each cell = 0.1° grid. Darker red = more emergencies in that area.</p>
          <HeatGrid points={analytics?.heatmapPoints || []} />
          {Object.keys(liveLocations).length > 0 && (
            <div style={{ marginTop: 20 }}>
              <p style={{ color: "#22c55e", fontWeight: 700, fontSize: 13, marginBottom: 10 }}>📍 Live Rescue Team Positions</p>
              {Object.values(liveLocations).map((loc) => (
                <div key={loc.sosId} className="typeRow">
                  <span>🚑 {loc.teamName}</span>
                  <strong style={{ color: "#22c55e" }}>{loc.latitude?.toFixed(4)}, {loc.longitude?.toFixed(4)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "teams" && <RescueTeamMonitor teams={teams} sos={sos} onRefresh={async () => { await fetchDashboard(true); }} />}
      {activeTab === "resources" && <ResourceTracker sos={sos} />}

      {activeTab === "cases" && (
        loading ? <p className="loading" style={{ padding: 20 }}>Loading cases...</p> :
          <CasesManager sos={sos} teams={teams} liveLocations={liveLocations} onRefresh={async () => { await fetchDashboard(true); }} />
      )}

      {activeTab === "manage" && <UserManagement onTeamsChange={() => fetchDashboard(true)} allSOS={sos} />}
    </div>
  );
}
