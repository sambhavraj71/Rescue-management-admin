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
function RescueTeamMonitor({ teams, sos }) {
  const teamStats = useMemo(() => teams.map((team) => {
    const active = sos.filter((s) => s.assignedRescueTeamName === team.name && ["assigned", "accepted"].includes(s.status));
    const done = sos.filter((s) => s.assignedRescueTeamName === team.name && s.status === "completed");
    return { ...team, active: active.length, completed: done.length, activeCases: active };
  }), [teams, sos]);
  return (
    <div className="panel">
      <h2>Rescue Team Monitoring</h2>
      {teamStats.length === 0 && <p className="empty">No rescue teams yet. Go to <strong>⚙️ Manage</strong> tab to add rescue teams.</p>}
      <div className="teamGrid">
        {teamStats.map((team) => (
          <div key={team._id} className="teamCard">
            <div className="teamHeader">
              <span className="teamName">{team.name}</span>
              <span className={`teamStatus ${team.active > 0 ? "teamBusy" : "teamFree"}`}>
                {team.active > 0 ? "🔴 On Mission" : "🟢 Available"}
              </span>
            </div>
            <p className="teamEmail">{team.email}</p>
            <div className="teamStats">
              <span>Active: <strong>{team.active}</strong></span>
              <span>Completed: <strong>{team.completed}</strong></span>
            </div>
            {team.activeCases.map((c) => (
              <div key={c._id} className="missionChip">🚨 {c.emergencyType} — {c.latitude?.toFixed(3)}, {c.longitude?.toFixed(3)}</div>
            ))}
          </div>
        ))}
      </div>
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
      onRefresh();
    } catch (e) {
      alert(e?.response?.data?.message || "Failed");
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

// ─── User Management ─────────────────────────────────────────
function UserManagement({ onTeamsChange }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "rescue" });
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [filter, setFilter] = useState("all");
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
    if (!form.name || !form.email || !form.password) { setMsg({ text: "All fields are required", ok: false }); return; }
    try {
      setSubmitting(true);
      setMsg({ text: "", ok: false });
      await axios.post(`${API}/auth/register`, form);
      setMsg({ text: `Account "${form.name}" created!`, ok: true });
      setForm({ name: "", email: "", password: "", role: "rescue" });
      fetchUsers();
      onTeamsChange();
    } catch (e) {
      setMsg({ text: e?.response?.data?.message || "Failed to create", ok: false });
    } finally { setSubmitting(false); }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;
    try {
      setDeleting(id);
      await axios.delete(`${API}/auth/users/${id}`);
      fetchUsers();
      onTeamsChange();
    } catch (e) { alert("Failed to delete"); }
    finally { setDeleting(""); }
  };

  const filtered = filter === "all" ? users : users.filter((u) => u.role === filter);

  return (
    <div>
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

      <div className="panel">
        <div className="manageHeader">
          <h2>👥 All Accounts ({users.length})</h2>
          <div className="filterRow">
            {["all", "user", "rescue", "admin"].map((r) => (
              <button key={r} className={`filterBtn ${filter === r ? "filterBtnActive" : ""}`} onClick={() => setFilter(r)}>
                {r.charAt(0).toUpperCase() + r.slice(1)} ({r === "all" ? users.length : users.filter((u) => u.role === r).length})
              </button>
            ))}
          </div>
        </div>
        {loading ? <p className="loading">Loading users...</p> : (
          <div className="userTable">
            <div className="userTableHead"><span>Name</span><span>Email</span><span>Role</span><span>Action</span></div>
            {filtered.length === 0 && <p className="empty">No accounts found.</p>}
            {filtered.map((u) => (
              <div key={u._id} className="userRow">
                <span className="userName">{u.name}</span>
                <span className="userEmail">{u.email}</span>
                <span className="rolePill" style={{ backgroundColor: (roleBadge[u.role] || "#64748b") + "33", color: roleBadge[u.role] || "#64748b" }}>{u.role}</span>
                <button className="deleteBtn" disabled={deleting === u._id} onClick={() => handleDelete(u._id, u.name)}>
                  {deleting === u._id ? "..." : "Delete"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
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
    try { const r = await axios.get(`${API}/sos/all`); setSOS(r.data || []); } catch (e) { console.log(e); }
    try { const r = await axios.get(`${API}/sos/analytics/summary`); setAnalytics(r.data || null); } catch (e) { console.log(e); }
    try { const r = await axios.get(`${API}/rescue/teams`); setTeams(r.data || []); } catch (e) { console.log(e); }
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
    { id: "overview", label: "📊 Overview" },
    { id: "heatmap", label: "🔥 Heatmap" },
    { id: "teams", label: "🛡 Teams" },
    { id: "resources", label: "📦 Resources" },
    { id: "cases", label: "🚨 Cases" },
    { id: "manage", label: "⚙️ Manage" },
  ];

  return (
    <div className="dashboard">
      <header className="hero">
        <div>
          <h1>🚨 Rescue Command Center</h1>
          <p>Live operations · Heatmaps · Team monitoring · Resource tracking</p>
        </div>
        <div className="liveIndicator"><span className="liveDot" />LIVE</div>
      </header>

      <section className="statGrid">
        <div className="statCard"><span>Total SOS</span><strong>{analytics?.totalSOS || 0}</strong></div>
        <div className="statCard"><span>Last 24h</span><strong>{analytics?.recentSOS || 0}</strong></div>
        {STATUS_ORDER.map((s) => (
          <div className="statCard" key={s}>
            <span style={{ color: STATUS_COLORS[s] }}>{s.toUpperCase()}</span>
            <strong>{statusData.find((x) => x.label === s)?.count || 0}</strong>
          </div>
        ))}
        <div className="statCard"><span>Teams</span><strong>{teams.length}</strong></div>
      </section>

      <nav className="tabNav">
        {TABS.map((t) => (
          <button key={t.id} className={`tabBtn ${activeTab === t.id ? "tabBtnActive" : ""}`} onClick={() => setActiveTab(t.id)}>
            {t.label}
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
          <p className="heatNote">Each cell = 0.1° grid. Darker red = more emergencies.</p>
          <HeatGrid points={analytics?.heatmapPoints || []} />
          {Object.keys(liveLocations).length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ color: "#22c55e" }}>📍 Live Rescue Team Positions</h3>
              {Object.values(liveLocations).map((loc) => (
                <div key={loc.sosId} className="typeRow">
                  <span>🚑 {loc.teamName}</span>
                  <strong>{loc.latitude?.toFixed(4)}, {loc.longitude?.toFixed(4)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "teams" && <RescueTeamMonitor teams={teams} sos={sos} />}
      {activeTab === "resources" && <ResourceTracker sos={sos} />}

      {activeTab === "cases" && (
        loading ? <p className="loading" style={{ padding: 20 }}>Loading cases...</p> :
          <CasesManager sos={sos} teams={teams} liveLocations={liveLocations} onRefresh={() => fetchDashboard(true)} />
      )}

      {activeTab === "manage" && <UserManagement onTeamsChange={() => fetchDashboard(true)} />}
    </div>
  );
}
