import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from './lib/supabaseClient';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Clock, QrCode, Users, Download, CheckCircle, AlertCircle,
  Plus, Save, Trash2, ScanLine, Lock, Unlock, BarChart3, Coffee,
  Briefcase, Utensils, Moon, User, Settings, FileSpreadsheet, LogOut,
  ShieldCheck, Play, Square, Edit3, Eye, EyeOff, CalendarDays
} from 'lucide-react';

const BREAK_REASONS = [
  { id: 'Shop Work', label: 'Shop Work', tag: 'Duty / Paid', color: '#2563eb', bg: '#dbeafe', icon: Briefcase },
  { id: 'Lunch', label: 'Lunch', tag: 'Personal Break', color: '#d97706', bg: '#fef3c7', icon: Utensils },
  { id: 'Prayer', label: 'Prayer', tag: 'Prayer Break', color: '#059669', bg: '#d1fae5', icon: Moon },
  { id: 'Personal Work', label: 'Personal Work', tag: 'Personal Break', color: '#dc2626', bg: '#fee2e2', icon: User }
];

const DAYS_OF_WEEK = [
  { dow: 1, short: 'Mon', label: 'Monday' },
  { dow: 2, short: 'Tue', label: 'Tuesday' },
  { dow: 3, short: 'Wed', label: 'Wednesday' },
  { dow: 4, short: 'Thu', label: 'Thursday' },
  { dow: 5, short: 'Fri', label: 'Friday' },
  { dow: 6, short: 'Sat', label: 'Saturday' },
  { dow: 0, short: 'Sun', label: 'Sunday' }
];

const formatLocalHHMM = (isoString) => {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
};

export default function App() {
  // Navigation & Security State
  const [activeTab, setActiveTab] = useState('kiosk'); // 'kiosk' | 'dashboard' | 'staff' | 'reports' | 'settings'
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [pendingTab, setPendingTab] = useState(null);
  const [storedAdminPin, setStoredAdminPin] = useState('Royal@2026');
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Live Clock
  const [nowTime, setNowTime] = useState(() => new Date());

  // Core Data State
  const [employees, setEmployees] = useState([]);
  const [dayShifts, setDayShifts] = useState([]);
  const [todayLogs, setTodayLogs] = useState([]);
  const [todayBreaks, setTodayBreaks] = useState([]);
  const [reportLogs, setReportLogs] = useState([]);
  const [reportBreaks, setReportBreaks] = useState([]);

  // Desktop Scanner & Kiosk State
  const [qrInput, setQrInput] = useState('');
  const [activeEmployeeModal, setActiveEmployeeModal] = useState(null);
  const [selectedBreakReason, setSelectedBreakReason] = useState('Shop Work');
  const [statusBanner, setStatusBanner] = useState(null);
  const [loading, setLoading] = useState(false);

  // Reports Filter State
  const [reportStartDate, setReportStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [reportEndDate, setReportEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [reportEmpFilter, setReportEmpFilter] = useState('ALL');

  // Admin: New Employee Form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newShiftStart, setNewShiftStart] = useState('09:00');
  const [newShiftEnd, setNewShiftEnd] = useState('21:00');
  const [newGrace, setNewGrace] = useState(15);
  const [selectedQrEmp, setSelectedQrEmp] = useState(null);

  // Admin: Weekly Day-Specific Shift Modal State
  const [weeklyShiftModalEmp, setWeeklyShiftModalEmp] = useState(null);
  const [weeklyDraftRows, setWeeklyDraftRows] = useState([]);

  // Admin: Change PIN State
  const [newPinValue, setNewPinValue] = useState('');
  const [confirmPinValue, setConfirmPinValue] = useState('');

  // Admin: Manual Override / Edit Past Record Modal
  const [overrideModal, setOverrideModal] = useState(null);

  const scannerInputRef = useRef(null);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  const getEffectiveShiftForDate = (employee, dateStr) => {
    const fallbackStart = employee?.shift_start || '09:00:00';
    const fallbackEnd = employee?.shift_end || '18:00:00';
    const fallbackGrace = Number(employee?.grace_minutes ?? 15);

    if (!employee || !dateStr) {
      return {
        shift_start: fallbackStart,
        shift_end: fallbackEnd,
        grace_minutes: fallbackGrace,
        is_day_off: false,
        isCustomDay: false
      };
    }

    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, (m || 1) - 1, d || 1);
    const dow = dateObj.getDay();

    const custom = dayShifts.find(
      (s) => String(s.employee_id) === String(employee.id) && Number(s.day_of_week) === dow
    );

    if (custom) {
      return {
        shift_start: custom.shift_start || fallbackStart,
        shift_end: custom.shift_end || fallbackEnd,
        grace_minutes: Number(custom.grace_minutes ?? fallbackGrace),
        is_day_off: Boolean(custom.is_day_off),
        isCustomDay: true
      };
    }

    return {
      shift_start: fallbackStart,
      shift_end: fallbackEnd,
      grace_minutes: fallbackGrace,
      is_day_off: false,
      isCustomDay: false
    };
  };

  useEffect(() => {
    if (
      activeTab === 'kiosk' &&
      !activeEmployeeModal &&
      !pendingTab &&
      !overrideModal &&
      !selectedQrEmp &&
      !weeklyShiftModalEmp
    ) {
      const timer = setTimeout(() => {
        scannerInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [activeTab, activeEmployeeModal, pendingTab, overrideModal, selectedQrEmp, weeklyShiftModalEmp, statusBanner]);

  useEffect(() => {
    const timer = setInterval(() => setNowTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchAdminPin();
    fetchEmployees();
    fetchDayShifts();
    fetchTodayData();
  }, []);

  useEffect(() => {
    if (isAdminUnlocked && (activeTab === 'reports' || activeTab === 'dashboard')) {
      fetchReportData();
    }
  }, [reportStartDate, reportEndDate, isAdminUnlocked, activeTab]);

  const showMessage = (type, text) => {
    setStatusBanner({ type, text });
    setTimeout(() => setStatusBanner(null), 5000);
  };

  const fetchAdminPin = async () => {
    const { data } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'admin_pin')
      .maybeSingle();
    if (data?.value) setStoredAdminPin(data.value);
  };

  const fetchEmployees = async () => {
    const { data, error } = await supabase
      .from('employees')
      .select('*')
      .order('name', { ascending: true });
    if (!error) setEmployees(data || []);
  };

  const fetchDayShifts = async () => {
    const { data, error } = await supabase
      .from('employee_day_shifts')
      .select('*');
    if (!error) setDayShifts(data || []);
  };

  const fetchTodayData = async () => {
    const { data: logs } = await supabase
      .from('attendance')
      .select('*, employees(id, name, role, shift_start, shift_end, grace_minutes)')
      .eq('date', todayStr)
      .order('clock_in', { ascending: true });

    setTodayLogs(logs || []);

    if (logs && logs.length > 0) {
      const attIds = logs.map((l) => l.id);
      const { data: brks } = await supabase
        .from('attendance_breaks')
        .select('*')
        .in('attendance_id', attIds)
        .order('break_start', { ascending: true });
      setTodayBreaks(brks || []);
    } else {
      setTodayBreaks([]);
    }
  };

  const fetchReportData = async () => {
    const { data: logs } = await supabase
      .from('attendance')
      .select('*, employees(id, name, role, shift_start, shift_end, grace_minutes)')
      .gte('date', reportStartDate)
      .lte('date', reportEndDate)
      .order('date', { ascending: false });

    setReportLogs(logs || []);

    if (logs && logs.length > 0) {
      const attIds = logs.map((l) => l.id);
      const { data: brks } = await supabase
        .from('attendance_breaks')
        .select('*')
        .in('attendance_id', attIds);
      setReportBreaks(brks || []);
    } else {
      setReportBreaks([]);
    }
  };

  const openWeeklyShiftEditor = (emp) => {
    const rows = DAYS_OF_WEEK.map((d) => {
      const existing = dayShifts.find(
        (s) => String(s.employee_id) === String(emp.id) && Number(s.day_of_week) === d.dow
      );
      return {
        dow: d.dow,
        label: d.label,
        short: d.short,
        shift_start: (existing?.shift_start || emp.shift_start || '09:00:00').slice(0, 5),
        shift_end: (existing?.shift_end || emp.shift_end || '21:00:00').slice(0, 5),
        grace_minutes: existing?.grace_minutes ?? emp.grace_minutes ?? 15,
        is_day_off: Boolean(existing?.is_day_off)
      };
    });
    setWeeklyDraftRows(rows);
    setWeeklyShiftModalEmp(emp);
  };

  const handleWeeklyDraftChange = (dow, field, value) => {
    setWeeklyDraftRows((prev) =>
      prev.map((row) => (row.dow === dow ? { ...row, [field]: value } : row))
    );
  };

  const handleSaveWeeklyShifts = async (e) => {
    e.preventDefault();
    if (!weeklyShiftModalEmp) return;
    setLoading(true);

    const payload = weeklyDraftRows.map((row) => ({
      employee_id: weeklyShiftModalEmp.id,
      day_of_week: row.dow,
      shift_start: `${row.shift_start}:00`,
      shift_end: `${row.shift_end}:00`,
      grace_minutes: Number(row.grace_minutes ?? 15),
      is_day_off: Boolean(row.is_day_off)
    }));

    const { error } = await supabase
      .from('employee_day_shifts')
      .upsert(payload, { onConflict: 'employee_id,day_of_week' });

    setLoading(false);
    if (error) {
      showMessage('error', 'Failed to save weekly shifts: ' + error.message);
    } else {
      await fetchDayShifts();
      const empName = weeklyShiftModalEmp.name;
      setWeeklyShiftModalEmp(null);
      showMessage('success', `Saved day-by-day shift schedule for ${empName}.`);
    }
  };

  const handleTabClick = (tabId) => {
    if (tabId === 'kiosk') {
      setActiveTab('kiosk');
      return;
    }
    if (isAdminUnlocked) {
      setActiveTab(tabId);
    } else {
      setPendingTab(tabId);
      setPinInput('');
    }
  };

  const handlePinSubmit = (e) => {
    e.preventDefault();
    if (pinInput === storedAdminPin) {
      setIsAdminUnlocked(true);
      setActiveTab(pendingTab || 'dashboard');
      setPendingTab(null);
      setPinInput('');
      showMessage('success', 'Admin workspace unlocked.');
    } else {
      showMessage('error', 'Incorrect Admin Password/PIN. Please try again.');
    }
  };

  const validateStrongPin = (pwd) => {
    const hasLetter = /[A-Za-z]/.test(pwd);
    const hasNumber = /[0-9]/.test(pwd);
    const hasSpecial = /[^A-Za-z0-9]/.test(pwd);
    return pwd.length >= 6 && hasLetter && hasNumber && hasSpecial;
  };

  const handleUpdateAdminPin = async (e) => {
    e.preventDefault();
    if (!validateStrongPin(newPinValue)) {
      showMessage('error', 'Password must be at least 6 characters and include letters, numbers, and a special character (e.g. Royal@2026).');
      return;
    }
    if (newPinValue !== confirmPinValue) {
      showMessage('error', 'New password and confirmation do not match.');
      return;
    }

    setLoading(true);
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: 'admin_pin', value: newPinValue }, { onConflict: 'key' });

    setLoading(false);
    if (error) {
      showMessage('error', 'Failed to update password: ' + error.message);
    } else {
      setStoredAdminPin(newPinValue);
      setNewPinValue('');
      setConfirmPinValue('');
      showMessage('success', 'Admin security password updated successfully.');
    }
  };

  const openEmployeeActionMenu = async (identifier) => {
    const clean = (identifier || '').trim();
    if (!clean) {
      showMessage('error', 'Please scan an employee QR badge.');
      return;
    }

    const emp = employees.find(
      (e) => e.qr_code === clean || String(e.id) === clean
    );
    if (!emp) {
      setQrInput('');
      showMessage('error', 'Employee QR badge not recognized.');
      return;
    }

    const { data: existingAtt } = await supabase
      .from('attendance')
      .select('*')
      .eq('employee_id', emp.id)
      .eq('date', todayStr)
      .maybeSingle();

    let openBreak = null;
    if (existingAtt) {
      const { data: brk } = await supabase
        .from('attendance_breaks')
        .select('*')
        .eq('attendance_id', existingAtt.id)
        .is('break_end', null)
        .maybeSingle();
      openBreak = brk || null;
    }

    const todayShift = getEffectiveShiftForDate(emp, todayStr);

    setQrInput('');
    setSelectedBreakReason('Shop Work');
    setActiveEmployeeModal({
      employee: emp,
      todayShift,
      attendance: existingAtt || null,
      openBreak
    });
  };

  const evaluatePunctuality = (employee, dateStr, nowDate) => {
    const dayShift = getEffectiveShiftForDate(employee, dateStr);
    const shiftStart = dayShift.shift_start || '09:00:00';
    const grace = Number(dayShift.grace_minutes ?? 15);
    const [hours, minutes] = shiftStart.split(':').map(Number);

    const deadline = new Date(nowDate);
    deadline.setHours(hours, minutes + grace, 0, 0);

    return nowDate > deadline ? 'Late' : 'Present';
  };

  const handleAttendanceAction = async (actionType) => {
    if (!activeEmployeeModal) return;
    const { employee, attendance, openBreak } = activeEmployeeModal;
    setLoading(true);
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      if (actionType === 'CLOCK_IN') {
        const status = evaluatePunctuality(employee, todayStr, now);
        const { error } = await supabase.from('attendance').upsert(
          {
            employee_id: employee.id,
            date: todayStr,
            clock_in: nowIso,
            status
          },
          { onConflict: ['employee_id', 'date'] }
        );
        if (error) throw error;
        showMessage('success', `${employee.name} clocked IN at ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${status}).`);
      }

      if (actionType === 'START_BREAK') {
        if (!attendance) throw new Error('Employee is not clocked in.');
        const { error } = await supabase.from('attendance_breaks').insert([
          {
            attendance_id: attendance.id,
            employee_id: employee.id,
            reason: selectedBreakReason,
            break_start: nowIso
          }
        ]);
        if (error) throw error;
        showMessage('info', `${employee.name} started ${selectedBreakReason} break.`);
      }

      if (actionType === 'END_BREAK') {
        if (!openBreak) throw new Error('No active break found.');
        const { error } = await supabase
          .from('attendance_breaks')
          .update({ break_end: nowIso })
          .eq('id', openBreak.id);
        if (error) throw error;
        showMessage('success', `${employee.name} resumed work from ${openBreak.reason} break.`);
      }

      if (actionType === 'CLOCK_OUT') {
        if (!attendance) throw new Error('Employee is not clocked in.');
        if (openBreak) {
          await supabase
            .from('attendance_breaks')
            .update({ break_end: nowIso })
            .eq('id', openBreak.id);
        }
        const { error } = await supabase
          .from('attendance')
          .update({ clock_out: nowIso })
          .eq('id', attendance.id);
        if (error) throw error;
        showMessage('success', `${employee.name} clocked OUT at ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`);
      }

      setActiveEmployeeModal(null);
      await fetchTodayData();
    } catch (err) {
      showMessage('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const getBreakBreakdownMs = (attendanceId, breaksSource) => {
    const relBreaks = breaksSource.filter((b) => b.attendance_id === attendanceId);
    let shopWorkMs = 0;
    let personalBreakMs = 0;

    relBreaks.forEach((b) => {
      const start = new Date(b.break_start).getTime();
      const end = b.break_end ? new Date(b.break_end).getTime() : Date.now();
      const diff = Math.max(0, end - start);
      if (b.reason === 'Shop Work') {
        shopWorkMs += diff;
      } else {
        personalBreakMs += diff;
      }
    });

    return { shopWorkMs, personalBreakMs, count: relBreaks.length, list: relBreaks };
  };

  const formatDurationMs = (ms) => {
    if (!ms || ms <= 0) return '0h 0m';
    const hrs = Math.floor(ms / 3600000);
    const mins = Math.floor((ms % 3600000) / 60000);
    return `${hrs}h ${mins}m`;
  };

  const calculateShiftMetrics = (log, breaksSource) => {
    const empObj = log.employees || employees.find((e) => e.id === log.employee_id);
    const dayShift = getEffectiveShiftForDate(empObj, log.date);

    if (!log.clock_in) {
      return { grossMs: 0, netDutyMs: 0, personalMs: 0, shopWorkMs: 0, overtimeMs: 0, dayShift };
    }

    const start = new Date(log.clock_in).getTime();
    const end = log.clock_out ? new Date(log.clock_out).getTime() : Date.now();
    const grossMs = Math.max(0, end - start);

    const { shopWorkMs, personalBreakMs } = getBreakBreakdownMs(log.id, breaksSource);
    const netDutyMs = Math.max(0, grossMs - personalBreakMs);

    const sStart = (dayShift.shift_start || '09:00:00').split(':').map(Number);
    const sEnd = (dayShift.shift_end || '18:00:00').split(':').map(Number);
    const scheduledMins = dayShift.is_day_off ? 0 : (sEnd[0] * 60 + sEnd[1]) - (sStart[0] * 60 + sStart[1]);
    const scheduledMs = Math.max(0, scheduledMins * 60000);

    const overtimeMs = log.clock_out && scheduledMs > 0 ? Math.max(0, netDutyMs - scheduledMs) : 0;

    return { grossMs, netDutyMs, personalMs: personalBreakMs, shopWorkMs, overtimeMs, dayShift };
  };

  const handleAddEmployee = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setLoading(true);

    const { error } = await supabase.from('employees').insert([
      {
        name: newName.trim(),
        email: newEmail.trim() || null,
        role: newRole.trim() || 'Staff',
        shift_start: `${newShiftStart}:00`,
        shift_end: `${newShiftEnd}:00`,
        grace_minutes: Number(newGrace)
      }
    ]);

    setLoading(false);
    if (error) {
      showMessage('error', 'Could not add employee: ' + error.message);
    } else {
      setNewName('');
      setNewEmail('');
      setNewRole('');
      fetchEmployees();
      showMessage('success', 'Employee added with default & day-customizable shift.');
    }
  };

  const handleEditEmployeeField = (empId, field, value) => {
    setEmployees((prev) => prev.map((e) => (e.id === empId ? { ...e, [field]: value } : e)));
  };

  const handleSaveEmployee = async (emp) => {
    setLoading(true);
    const { error } = await supabase
      .from('employees')
      .update({
        name: emp.name,
        email: emp.email?.trim() || null,
        role: emp.role,
        shift_start: emp.shift_start,
        shift_end: emp.shift_end,
        grace_minutes: Number(emp.grace_minutes)
      })
      .eq('id', emp.id);

    setLoading(false);
    if (error) {
      showMessage('error', 'Failed to update employee: ' + error.message);
    } else {
      showMessage('success', `Updated default shift & profile for ${emp.name}.`);
      fetchTodayData();
    }
  };

  const handleDeleteEmployee = async (emp) => {
    if (!window.confirm(`Delete ${emp.name} and all their attendance history?`)) return;
    const { error } = await supabase.from('employees').delete().eq('id', emp.id);
    if (error) {
      showMessage('error', error.message);
    } else {
      fetchEmployees();
      fetchDayShifts();
      fetchTodayData();
      showMessage('success', `${emp.name} removed.`);
    }
  };

  const openEditAttendanceModal = (log) => {
    setOverrideModal({
      employeeId: log.employee_id,
      date: log.date,
      clockInTime: formatLocalHHMM(log.clock_in),
      clockOutTime: formatLocalHHMM(log.clock_out),
      status: log.status || 'Present'
    });
  };

  const handleSaveManualOverride = async (e) => {
    e.preventDefault();
    if (!overrideModal) return;
    setLoading(true);

    const { employeeId, date, clockInTime, clockOutTime, status } = overrideModal;
    const clockInIso = clockInTime ? new Date(`${date}T${clockInTime}:00`).toISOString() : null;
    const clockOutIso = clockOutTime ? new Date(`${date}T${clockOutTime}:00`).toISOString() : null;

    const { error } = await supabase.from('attendance').upsert(
      {
        employee_id: employeeId,
        date,
        clock_in: clockInIso,
        clock_out: clockOutIso,
        status
      },
      { onConflict: ['employee_id', 'date'] }
    );

    setLoading(false);
    if (error) {
      showMessage('error', 'Failed to save attendance record: ' + error.message);
    } else {
      setOverrideModal(null);
      await fetchTodayData();
      if (isAdminUnlocked && (activeTab === 'reports' || activeTab === 'dashboard')) {
        await fetchReportData();
      }
      showMessage('success', `Attendance timing updated for ${date}.`);
    }
  };

  const handleDeleteAttendance = async (log) => {
    const empName = log.employees?.name || 'this employee';
    if (!window.confirm(`Delete attendance record for ${empName} on ${log.date}?`)) return;

    setLoading(true);
    const { error } = await supabase
      .from('attendance')
      .delete()
      .eq('id', log.id);

    setLoading(false);
    if (error) {
      showMessage('error', 'Failed to delete record: ' + error.message);
    } else {
      await fetchTodayData();
      if (isAdminUnlocked && (activeTab === 'reports' || activeTab === 'dashboard')) {
        await fetchReportData();
      }
      showMessage('success', `Deleted attendance record for ${empName} (${log.date}).`);
    }
  };

  const exportDetailedCsv = () => {
    const filtered = reportLogs.filter((l) => reportEmpFilter === 'ALL' || l.employee_id === reportEmpFilter);
    const headers = [
      'Date', 'Employee', 'Role', 'Day Shift', 'Clock In', 'Clock Out',
      'Shop Work Break', 'Personal/Lunch/Prayer Break', 'Net Duty Hours', 'Overtime', 'Status', 'Break Details'
    ];

    const rows = filtered.map((log) => {
      const m = calculateShiftMetrics(log, reportBreaks);
      const shiftLabel = m.dayShift.is_day_off
        ? 'Day Off'
        : `${(m.dayShift.shift_start || '09:00').slice(0, 5)}-${(m.dayShift.shift_end || '18:00').slice(0, 5)}`;
      const bList = reportBreaks
        .filter((b) => b.attendance_id === log.id)
        .map((b) => `${b.reason} (${new Date(b.break_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}-${b.break_end ? new Date(b.break_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active'})`)
        .join('; ');

      return [
        log.date,
        log.employees?.name || '',
        log.employees?.role || '',
        shiftLabel,
        log.clock_in ? new Date(log.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-',
        log.clock_out ? new Date(log.clock_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-',
        formatDurationMs(m.shopWorkMs),
        formatDurationMs(m.personalMs),
        formatDurationMs(m.netDutyMs),
        formatDurationMs(m.overtimeMs),
        log.status,
        bList || 'None'
      ];
    });

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');

    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `RoyalStore_Attendance_${reportStartDate}_to_${reportEndDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const todayStats = useMemo(() => {
    const presentCount = todayLogs.filter((l) => l.status === 'Present' || l.status === 'Late').length;
    const lateCount = todayLogs.filter((l) => l.status === 'Late').length;
    const onBreakCount = todayBreaks.filter((b) => !b.break_end).length;
    const absentCount = Math.max(0, employees.length - presentCount);
    return { total: employees.length, present: presentCount, late: lateCount, onBreak: onBreakCount, absent: absentCount };
  }, [employees, todayLogs, todayBreaks]);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc', color: '#0f172a', fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}>
      {/* Top Executive Navbar */}
      <nav style={{ backgroundColor: '#0f172a', color: '#f8fafc', padding: '0.85rem 1.5rem', boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ backgroundColor: '#2563eb', padding: '0.5rem', borderRadius: '0.6rem', display: 'flex' }}>
              <Clock size={24} color="#ffffff" />
            </div>
            <div>
              <div style={{ fontWeight: '700', fontSize: '1.15rem', letterSpacing: '-0.01em' }}>ROYAL STORE</div>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Desktop QR Attendance & Shift Suite</div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {[
              { id: 'kiosk', label: 'Desktop QR Kiosk', icon: QrCode, locked: false },
              { id: 'dashboard', label: 'Live Overview', icon: BarChart3, locked: true },
              { id: 'staff', label: 'Staff & Shifts', icon: Users, locked: true },
              { id: 'reports', label: 'Reports & Audit', icon: FileSpreadsheet, locked: true },
              { id: 'settings', label: 'Security', icon: Settings, locked: true }
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleTabClick(tab.id)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 0.9rem', borderRadius: '0.5rem',
                    border: 'none', cursor: 'pointer', fontSize: '0.85rem', fontWeight: '600', transition: 'all 0.15s',
                    backgroundColor: isActive ? '#2563eb' : 'rgba(255,255,255,0.08)',
                    color: isActive ? '#ffffff' : '#cbd5e1'
                  }}
                >
                  <Icon size={16} />
                  <span>{tab.label}</span>
                  {tab.locked && !isAdminUnlocked && <Lock size={12} color="#94a3b8" />}
                </button>
              );
            })}

            {isAdminUnlocked && (
              <button
                onClick={() => {
                  setIsAdminUnlocked(false);
                  setActiveTab('kiosk');
                  showMessage('info', 'Admin session locked.');
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.5rem 0.8rem', borderRadius: '0.5rem',
                  border: '1px solid #475569', backgroundColor: 'transparent', color: '#fca5a5', cursor: 'pointer', fontSize: '0.8rem', fontWeight: '600'
                }}
                title="Lock Admin Session"
              >
                <LogOut size={15} /> Lock
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Main Content Container */}
      <main style={{ maxWidth: '1200px', margin: '0 auto', padding: '1.5rem 1rem' }}>
        {statusBanner && (
          <div
            style={{
              display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.9rem 1.1rem', borderRadius: '0.6rem',
              marginBottom: '1.25rem', fontWeight: '500', boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
              backgroundColor: statusBanner.type === 'error' ? '#fee2e2' : statusBanner.type === 'success' ? '#dcfce7' : '#e0f2fe',
              color: statusBanner.type === 'error' ? '#991b1b' : statusBanner.type === 'success' ? '#166534' : '#075985',
              borderLeft: `4px solid ${statusBanner.type === 'error' ? '#dc2626' : statusBanner.type === 'success' ? '#16a34a' : '#0284c7'}`
            }}
          >
            {statusBanner.type === 'error' ? <AlertCircle size={20} /> : <CheckCircle size={20} />}
            <span>{statusBanner.text}</span>
          </div>
        )}

        {/* =========================================================
            TAB 1: DESKTOP QR SCANNER KIOSK (NO PIN REQUIRED)
           ========================================================= */}
        {activeTab === 'kiosk' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.5rem' }}>
            <div style={{ backgroundColor: '#ffffff', borderRadius: '1rem', padding: '1.5rem', boxShadow: '0 4px 12px rgba(15,23,42,0.06)', border: '1px solid #e2e8f0' }}>
              <div style={{ textAlign: 'center', paddingBottom: '1.25rem', borderBottom: '1px solid #f1f5f9', marginBottom: '1.25rem' }}>
                <div style={{ fontSize: '2.25rem', fontWeight: '800', color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                  {nowTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </div>
                <div style={{ fontSize: '0.9rem', color: '#64748b', fontWeight: '500' }}>
                  {nowTime.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                </div>
              </div>

              <div style={{ backgroundColor: '#eff6ff', border: '2px dashed #2563eb', borderRadius: '0.85rem', padding: '1.15rem', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#1d4ed8', fontWeight: '700', fontSize: '1rem', marginBottom: '0.4rem' }}>
                  <ScanLine size={20} />
                  <span>Desktop QR Scanner Ready</span>
                </div>
                <p style={{ fontSize: '0.83rem', color: '#334155', margin: '0 0 0.85rem 0' }}>
                  Scan an employee QR badge using the scanner attached to this computer. The input stays focused automatically.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    openEmployeeActionMenu(qrInput);
                  }}
                  style={{ display: 'flex', gap: '0.5rem' }}
                >
                  <input
                    ref={scannerInputRef}
                    type="text"
                    autoFocus
                    placeholder="Scan QR badge here..."
                    value={qrInput}
                    onChange={(e) => setQrInput(e.target.value)}
                    style={{
                      flex: 1, padding: '0.7rem 0.9rem', borderRadius: '0.5rem',
                      border: '2px solid #2563eb', backgroundColor: '#ffffff', fontSize: '0.95rem', fontWeight: '500'
                    }}
                  />
                  <button
                    type="submit"
                    style={{
                      padding: '0.7rem 1rem', backgroundColor: '#2563eb', color: '#fff',
                      border: 'none', borderRadius: '0.5rem', fontWeight: '700', cursor: 'pointer'
                    }}
                  >
                    Enter
                  </button>
                </form>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: '600', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Or Click Staff Card Directly
                  </span>
                  <button
                    type="button"
                    onClick={() => scannerInputRef.current?.focus()}
                    style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '0.78rem', fontWeight: '600', cursor: 'pointer' }}
                  >
                    Refocus Scanner
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '0.6rem', maxHeight: '250px', overflowY: 'auto' }}>
                  {employees.map((emp) => {
                    const log = todayLogs.find((l) => l.employee_id === emp.id);
                    const activeBrk = log ? todayBreaks.find((b) => b.attendance_id === log.id && !b.break_end) : null;
                    const todayShift = getEffectiveShiftForDate(emp, todayStr);

                    let badgeText = todayShift.is_day_off ? 'Day Off' : 'Not In';
                    let badgeBg = todayShift.is_day_off ? '#fef2f2' : '#f1f5f9';
                    let badgeColor = todayShift.is_day_off ? '#b91c1c' : '#64748b';

                    if (log?.clock_out) {
                      badgeText = 'Shift Done';
                      badgeBg = '#e2e8f0';
                      badgeColor = '#334155';
                    } else if (activeBrk) {
                      badgeText = `On ${activeBrk.reason}`;
                      badgeBg = '#fef3c7';
                      badgeColor = '#b45309';
                    } else if (log?.clock_in) {
                      badgeText = 'On Duty';
                      badgeBg = '#dcfce7';
                      badgeColor = '#15803d';
                    }

                    return (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => openEmployeeActionMenu(emp.id)}
                        style={{
                          textAlign: 'left', padding: '0.7rem', borderRadius: '0.6rem', border: '1px solid #e2e8f0',
                          backgroundColor: '#ffffff', cursor: 'pointer'
                        }}
                      >
                        <div style={{ fontWeight: '700', fontSize: '0.9rem', color: '#0f172a', marginBottom: '0.15rem' }}>{emp.name}</div>
                        <div style={{ fontSize: '0.73rem', color: '#64748b', marginBottom: '0.35rem' }}>
                          {todayShift.is_day_off
                            ? 'Day Off'
                            : `${todayShift.shift_start.slice(0, 5)}–${todayShift.shift_end.slice(0, 5)}`}
                        </div>
                        <span style={{ display: 'inline-block', padding: '0.15rem 0.5rem', borderRadius: '9999px', fontSize: '0.7rem', fontWeight: '600', backgroundColor: badgeBg, color: badgeColor }}>
                          {badgeText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '1rem', padding: '1.5rem', boxShadow: '0 4px 12px rgba(15,23,42,0.06)', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h2 style={{ fontSize: '1.1rem', fontWeight: '700', margin: 0 }}>Today's Live Floor Status</h2>
                <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: '600' }}>
                  {todayStats.present} / {todayStats.total} Checked In
                </span>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b', fontSize: '0.8rem' }}>
                      <th style={{ padding: '0.6rem' }}>Staff</th>
                      <th style={{ padding: '0.6rem' }}>Today Shift</th>
                      <th style={{ padding: '0.6rem' }}>In / Out</th>
                      <th style={{ padding: '0.6rem' }}>Breaks</th>
                      <th style={{ padding: '0.6rem' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {todayLogs.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.9rem' }}>
                          No check-ins recorded yet today.
                        </td>
                      </tr>
                    ) : (
                      todayLogs.map((log) => {
                        const activeBrk = todayBreaks.find((b) => b.attendance_id === log.id && !b.break_end);
                        const brkInfo = getBreakBreakdownMs(log.id, todayBreaks);
                        const metrics = calculateShiftMetrics(log, todayBreaks);
                        return (
                          <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9', fontSize: '0.88rem' }}>
                            <td style={{ padding: '0.65rem' }}>
                              <div style={{ fontWeight: '600' }}>{log.employees?.name}</div>
                              <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{log.employees?.role}</div>
                            </td>
                            <td style={{ padding: '0.65rem', fontSize: '0.8rem', color: '#475569' }}>
                              {metrics.dayShift.is_day_off
                                ? 'Day Off'
                                : `${metrics.dayShift.shift_start.slice(0, 5)}–${metrics.dayShift.shift_end.slice(0, 5)}`}
                            </td>
                            <td style={{ padding: '0.65rem', fontSize: '0.82rem' }}>
                              <div>In: <strong>{log.clock_in ? new Date(log.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}</strong></div>
                              <div style={{ color: '#64748b' }}>Out: {log.clock_out ? new Date(log.clock_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active'}</div>
                            </td>
                            <td style={{ padding: '0.65rem', fontSize: '0.78rem' }}>
                              {brkInfo.count === 0 ? (
                                <span style={{ color: '#94a3b8' }}>None</span>
                              ) : (
                                <div>
                                  {brkInfo.shopWorkMs > 0 && <div style={{ color: '#2563eb' }}>Shop: {formatDurationMs(brkInfo.shopWorkMs)}</div>}
                                  {brkInfo.personalMs > 0 && <div style={{ color: '#d97706' }}>Break: {formatDurationMs(brkInfo.personalMs)}</div>}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '0.65rem' }}>
                              {activeBrk ? (
                                <span style={{ padding: '0.2rem 0.55rem', borderRadius: '9999px', fontSize: '0.75rem', fontWeight: '600', backgroundColor: '#fef3c7', color: '#b45309' }}>
                                  Break: {activeBrk.reason}
                                </span>
                              ) : (
                                <span
                                  style={{
                                    padding: '0.2rem 0.55rem', borderRadius: '9999px', fontSize: '0.75rem', fontWeight: '600',
                                    backgroundColor: log.status === 'Late' ? '#fee2e2' : '#dcfce7',
                                    color: log.status === 'Late' ? '#b91c1c' : '#15803d'
                                  }}
                                >
                                  {log.status}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================
            TAB 2: ADMIN LIVE ANALYTICS & KPI OVERVIEW
           ========================================================= */}
        {activeTab === 'dashboard' && isAdminUnlocked && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
              <div style={{ backgroundColor: '#fff', padding: '1.25rem', borderRadius: '0.85rem', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: '600' }}>TOTAL ACTIVE STAFF</div>
                <div style={{ fontSize: '2rem', fontWeight: '800', color: '#0f172a', marginTop: '0.25rem' }}>{todayStats.total}</div>
              </div>
              <div style={{ backgroundColor: '#fff', padding: '1.25rem', borderRadius: '0.85rem', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.8rem', color: '#16a34a', fontWeight: '600' }}>CHECKED IN TODAY</div>
                <div style={{ fontSize: '2rem', fontWeight: '800', color: '#15803d', marginTop: '0.25rem' }}>{todayStats.present}</div>
              </div>
              <div style={{ backgroundColor: '#fff', padding: '1.25rem', borderRadius: '0.85rem', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.8rem', color: '#d97706', fontWeight: '600' }}>CURRENTLY ON BREAK</div>
                <div style={{ fontSize: '2rem', fontWeight: '800', color: '#b45309', marginTop: '0.25rem' }}>{todayStats.onBreak}</div>
              </div>
              <div style={{ backgroundColor: '#fff', padding: '1.25rem', borderRadius: '0.85rem', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.8rem', color: '#dc2626', fontWeight: '600' }}>LATE / NOT CLOCKED IN</div>
                <div style={{ fontSize: '2rem', fontWeight: '800', color: '#b91c1c', marginTop: '0.25rem' }}>
                  {todayStats.late} <span style={{ fontSize: '1rem', fontWeight: '500', color: '#64748b' }}>late</span> / {todayStats.absent} <span style={{ fontSize: '1rem', fontWeight: '500', color: '#64748b' }}>away</span>
                </div>
              </div>
            </div>

            <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <h2 style={{ fontSize: '1.15rem', fontWeight: '700', margin: 0 }}>Today's Duty & Break Audit ({todayStr})</h2>
                <button
                  onClick={() =>
                    setOverrideModal({
                      employeeId: employees[0]?.id || '',
                      date: todayStr,
                      clockInTime: '09:00',
                      clockOutTime: '',
                      status: 'Present'
                    })
                  }
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.55rem 1rem', backgroundColor: '#0f172a', color: '#fff', border: 'none', borderRadius: '0.5rem', fontWeight: '600', cursor: 'pointer', fontSize: '0.85rem' }}
                >
                  <Edit3 size={16} /> Manual Punch / Leave Override
                </button>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '820px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b', fontSize: '0.82rem' }}>
                      <th style={{ padding: '0.7rem' }}>Employee</th>
                      <th style={{ padding: '0.7rem' }}>Today Shift</th>
                      <th style={{ padding: '0.7rem' }}>Clock In</th>
                      <th style={{ padding: '0.7rem' }}>Clock Out</th>
                      <th style={{ padding: '0.7rem' }}>Shop Work Break</th>
                      <th style={{ padding: '0.7rem' }}>Personal/Lunch/Prayer</th>
                      <th style={{ padding: '0.7rem' }}>Net Duty</th>
                      <th style={{ padding: '0.7rem' }}>Status</th>
                      <th style={{ padding: '0.7rem' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {todayLogs.length === 0 ? (
                      <tr>
                        <td colSpan="9" style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.9rem' }}>
                          No attendance logs recorded for today.
                        </td>
                      </tr>
                    ) : (
                      todayLogs.map((log) => {
                        const metrics = calculateShiftMetrics(log, todayBreaks);
                        return (
                          <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9', fontSize: '0.88rem' }}>
                            <td style={{ padding: '0.7rem', fontWeight: '600' }}>{log.employees?.name}</td>
                            <td style={{ padding: '0.7rem', color: '#475569' }}>
                              {metrics.dayShift.is_day_off
                                ? 'Day Off'
                                : `${metrics.dayShift.shift_start.slice(0, 5)} – ${metrics.dayShift.shift_end.slice(0, 5)}`}
                            </td>
                            <td style={{ padding: '0.7rem' }}>{log.clock_in ? new Date(log.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}</td>
                            <td style={{ padding: '0.7rem' }}>{log.clock_out ? new Date(log.clock_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Working'}</td>
                            <td style={{ padding: '0.7rem', color: '#2563eb', fontWeight: '500' }}>{formatDurationMs(metrics.shopWorkMs)}</td>
                            <td style={{ padding: '0.7rem', color: '#d97706', fontWeight: '500' }}>{formatDurationMs(metrics.personalMs)}</td>
                            <td style={{ padding: '0.7rem', fontWeight: '700' }}>{formatDurationMs(metrics.netDutyMs)}</td>
                            <td style={{ padding: '0.7rem' }}>
                              <span style={{ padding: '0.2rem 0.6rem', borderRadius: '9999px', fontSize: '0.78rem', fontWeight: '600', backgroundColor: log.status === 'Late' ? '#fee2e2' : '#dcfce7', color: log.status === 'Late' ? '#b91c1c' : '#15803d' }}>
                                {log.status}
                              </span>
                            </td>
                            <td style={{ padding: '0.7rem' }}>
                              <button
                                type="button"
                                onClick={() => handleDeleteAttendance(log)}
                                disabled={loading}
                                style={{ padding: '0.4rem', backgroundColor: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '0.35rem', cursor: 'pointer' }}
                                title="Delete Attendance Record"
                              >
                                <Trash2 size={15} />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================
            TAB 3: ADMIN STAFF & INDIVIDUAL SHIFTS
           ========================================================= */}
        {activeTab === 'staff' && isAdminUnlocked && (
          <div>
            <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #e2e8f0', marginBottom: '1.5rem' }}>
              <h2 style={{ fontSize: '1.15rem', fontWeight: '700', marginBottom: '0.35rem' }}>Onboard New Employee & Set Default Shift</h2>
              <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 0, marginBottom: '1rem' }}>
                Sets the fallback shift; click <strong>Weekly Shifts</strong> on any employee below to set different timings for each day of the week.
              </p>
              <form onSubmit={handleAddEmployee} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.85rem', alignItems: 'end' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: '#475569', marginBottom: '0.25rem' }}>Full Name *</label>
                  <input type="text" required placeholder="e.g. Bilal Ahmed" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: '#475569', marginBottom: '0.25rem' }}>Email (Optional)</label>
                  <input type="email" placeholder="Optional" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: '#475569', marginBottom: '0.25rem' }}>Role</label>
                  <input type="text" placeholder="e.g. Cashier" value={newRole} onChange={(e) => setNewRole(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: '#475569', marginBottom: '0.25rem' }}>Default Start</label>
                  <input type="time" value={newShiftStart} onChange={(e) => setNewShiftStart(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: '#475569', marginBottom: '0.25rem' }}>Default End</label>
                  <input type="time" value={newShiftEnd} onChange={(e) => setNewShiftEnd(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: '#475569', marginBottom: '0.25rem' }}>Grace (mins)</label>
                  <input type="number" min="0" max="120" value={newGrace} onChange={(e) => setNewGrace(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <button type="submit" disabled={loading} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem 1rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.4rem', fontWeight: '600', cursor: 'pointer' }}>
                  <Plus size={18} /> Add Staff
                </button>
              </form>
            </div>

            <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #e2e8f0' }}>
              <h2 style={{ fontSize: '1.15rem', fontWeight: '700', marginBottom: '1rem' }}>Employee Shifts, Day Schedules & QR Badges</h2>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '880px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b', fontSize: '0.82rem' }}>
                      <th style={{ padding: '0.65rem' }}>Name</th>
                      <th style={{ padding: '0.65rem' }}>Role</th>
                      <th style={{ padding: '0.65rem' }}>Default Start</th>
                      <th style={{ padding: '0.65rem' }}>Default End</th>
                      <th style={{ padding: '0.65rem' }}>Grace (m)</th>
                      <th style={{ padding: '0.65rem' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employees.map((emp) => {
                      const customCount = dayShifts.filter((s) => String(s.employee_id) === String(emp.id)).length;
                      return (
                        <tr key={emp.id} style={{ borderBottom: '1px solid #f1f5f9', fontSize: '0.9rem' }}>
                          <td style={{ padding: '0.65rem', fontWeight: '600' }}>{emp.name}</td>
                          <td style={{ padding: '0.65rem' }}>
                            <input type="text" value={emp.role || ''} onChange={(e) => handleEditEmployeeField(emp.id, 'role', e.target.value)} style={{ width: '115px', padding: '0.4rem', borderRadius: '0.3rem', border: '1px solid #cbd5e1' }} />
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            <input type="time" value={(emp.shift_start || '09:00:00').slice(0, 5)} onChange={(e) => handleEditEmployeeField(emp.id, 'shift_start', `${e.target.value}:00`)} style={{ padding: '0.4rem', borderRadius: '0.3rem', border: '1px solid #cbd5e1' }} />
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            <input type="time" value={(emp.shift_end || '18:00:00').slice(0, 5)} onChange={(e) => handleEditEmployeeField(emp.id, 'shift_end', `${e.target.value}:00`)} style={{ padding: '0.4rem', borderRadius: '0.3rem', border: '1px solid #cbd5e1' }} />
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            <input type="number" value={emp.grace_minutes ?? 15} onChange={(e) => handleEditEmployeeField(emp.id, 'grace_minutes', e.target.value)} style={{ width: '60px', padding: '0.4rem', borderRadius: '0.3rem', border: '1px solid #cbd5e1' }} />
                          </td>
                          <td style={{ padding: '0.65rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => openWeeklyShiftEditor(emp)}
                              style={{
                                display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.45rem 0.7rem',
                                backgroundColor: customCount > 0 ? '#0f172a' : '#e0f2fe',
                                color: customCount > 0 ? '#ffffff' : '#0369a1',
                                border: 'none', borderRadius: '0.35rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: '600'
                              }}
                            >
                              <CalendarDays size={14} /> Weekly Shifts{customCount > 0 ? ` (${customCount})` : ''}
                            </button>
                            <button onClick={() => handleSaveEmployee(emp)} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.45rem 0.7rem', backgroundColor: '#16a34a', color: '#fff', border: 'none', borderRadius: '0.35rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: '600' }}>
                              <Save size={14} /> Save
                            </button>
                            <button onClick={() => setSelectedQrEmp(emp)} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.45rem 0.7rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.35rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: '600' }}>
                              <QrCode size={14} /> Badge
                            </button>
                            <button onClick={() => handleDeleteEmployee(emp)} style={{ padding: '0.45rem', backgroundColor: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '0.35rem', cursor: 'pointer' }} title="Delete">
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================
            TAB 4: MONTHLY PAYROLL & AUDIT REPORTS
           ========================================================= */}
        {activeTab === 'reports' && isAdminUnlocked && (
          <div style={{ backgroundColor: '#fff', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
              <h2 style={{ fontSize: '1.15rem', fontWeight: '700', margin: 0 }}>Attendance, Break & Overtime Audit Report</h2>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <select value={reportEmpFilter} onChange={(e) => setReportEmpFilter(e.target.value)} style={{ padding: '0.45rem 0.65rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}>
                  <option value="ALL">All Employees</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
                <input type="date" value={reportStartDate} onChange={(e) => setReportStartDate(e.target.value)} style={{ padding: '0.45rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                <span style={{ color: '#64748b' }}>to</span>
                <input type="date" value={reportEndDate} onChange={(e) => setReportEndDate(e.target.value)} style={{ padding: '0.45rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                <button onClick={exportDetailedCsv} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 0.9rem', backgroundColor: '#16a34a', color: '#fff', border: 'none', borderRadius: '0.4rem', fontWeight: '600', cursor: 'pointer', fontSize: '0.85rem' }}>
                  <Download size={16} /> Export CSV
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '940px' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#64748b', fontSize: '0.8rem' }}>
                    <th style={{ padding: '0.65rem' }}>Date</th>
                    <th style={{ padding: '0.65rem' }}>Employee</th>
                    <th style={{ padding: '0.65rem' }}>Day Shift</th>
                    <th style={{ padding: '0.65rem' }}>In / Out</th>
                    <th style={{ padding: '0.65rem' }}>Shop Work Break</th>
                    <th style={{ padding: '0.65rem' }}>Lunch/Prayer/Personal</th>
                    <th style={{ padding: '0.65rem' }}>Net Duty</th>
                    <th style={{ padding: '0.65rem' }}>Overtime</th>
                    <th style={{ padding: '0.65rem' }}>Status</th>
                    <th style={{ padding: '0.65rem' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reportLogs
                    .filter((l) => reportEmpFilter === 'ALL' || l.employee_id === reportEmpFilter)
                    .map((log) => {
                      const m = calculateShiftMetrics(log, reportBreaks);
                      return (
                        <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9', fontSize: '0.86rem' }}>
                          <td style={{ padding: '0.65rem', fontWeight: '500' }}>{log.date}</td>
                          <td style={{ padding: '0.65rem', fontWeight: '600' }}>{log.employees?.name}</td>
                          <td style={{ padding: '0.65rem', color: '#475569' }}>
                            {m.dayShift.is_day_off
                              ? 'Day Off'
                              : `${(m.dayShift.shift_start || '09:00').slice(0, 5)}–${(m.dayShift.shift_end || '18:00').slice(0, 5)}`}
                          </td>
                          <td style={{ padding: '0.65rem' }}>
                            {log.clock_in ? new Date(log.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'} →{' '}
                            {log.clock_out ? new Date(log.clock_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}
                          </td>
                          <td style={{ padding: '0.65rem', color: '#2563eb' }}>{formatDurationMs(m.shopWorkMs)}</td>
                          <td style={{ padding: '0.65rem', color: '#d97706' }}>{formatDurationMs(m.personalMs)}</td>
                          <td style={{ padding: '0.65rem', fontWeight: '700' }}>{formatDurationMs(m.netDutyMs)}</td>
                          <td style={{ padding: '0.65rem', color: '#059669', fontWeight: '600' }}>{formatDurationMs(m.overtimeMs)}</td>
                          <td style={{ padding: '0.65rem' }}>{log.status}</td>
                          <td style={{ padding: '0.65rem' }}>
                            <div style={{ display: 'flex', gap: '0.35rem' }}>
                              <button
                                type="button"
                                onClick={() => openEditAttendanceModal(log)}
                                disabled={loading}
                                style={{ padding: '0.4rem', backgroundColor: '#dbeafe', color: '#1d4ed8', border: 'none', borderRadius: '0.35rem', cursor: 'pointer' }}
                                title="Edit In / Out Time"
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAttendance(log)}
                                disabled={loading}
                                style={{ padding: '0.4rem', backgroundColor: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '0.35rem', cursor: 'pointer' }}
                                title="Delete Attendance Record"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =========================================================
            TAB 5: ADMIN SECURITY SETTINGS (ALPHANUMERIC + SPECIAL PIN)
           ========================================================= */}
        {activeTab === 'settings' && isAdminUnlocked && (
          <div style={{ maxWidth: '480px', margin: '0 auto', backgroundColor: '#fff', padding: '1.75rem', borderRadius: '1rem', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.75rem' }}>
              <ShieldCheck size={26} color="#2563eb" />
              <h2 style={{ fontSize: '1.2rem', fontWeight: '700', margin: 0 }}>Admin Security Password / PIN</h2>
            </div>
            <p style={{ fontSize: '0.88rem', color: '#64748b', marginBottom: '1.25rem' }}>
              Must be at least 6 characters and combine <strong>letters</strong>, <strong>numbers</strong>, and a <strong>special character</strong> (for example: <code>Royal@2026</code>).
            </p>
            <form onSubmit={handleUpdateAdminPin} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '600', marginBottom: '0.3rem' }}>New Admin Password / PIN</label>
                <input
                  type="password"
                  required
                  placeholder="e.g. Store#9988"
                  value={newPinValue}
                  onChange={(e) => setNewPinValue(e.target.value)}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '600', marginBottom: '0.3rem' }}>Confirm New Password / PIN</label>
                <input
                  type="password"
                  required
                  placeholder="Re-enter password"
                  value={confirmPinValue}
                  onChange={(e) => setConfirmPinValue(e.target.value)}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
                />
              </div>
              <button type="submit" disabled={loading} style={{ padding: '0.7rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.5rem', fontWeight: '700', cursor: 'pointer' }}>
                Update Security Password
              </button>
            </form>
          </div>
        )}
      </main>

      {/* =========================================================
          MODAL 0: DAY-BY-DAY WEEKLY SHIFT SCHEDULE EDITOR
         ========================================================= */}
      {weeklyShiftModalEmp && (
        <div
          onClick={() => setWeeklyShiftModalEmp(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', zIndex: 60 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#fff', padding: '1.75rem', borderRadius: '1rem', maxWidth: '640px', width: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 15px 30px rgba(0,0,0,0.25)' }}
          >
            <h3 style={{ margin: '0 0 0.25rem 0', fontSize: '1.2rem' }}>Day-by-Day Shifts — {weeklyShiftModalEmp.name}</h3>
            <p style={{ margin: '0 0 1.15rem 0', fontSize: '0.83rem', color: '#64748b' }}>
              Set custom start/end times or mark a day as Day Off for each day of the week.
            </p>

            <form onSubmit={handleSaveWeeklyShifts}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1.25rem' }}>
                {weeklyDraftRows.map((row) => (
                  <div
                    key={row.dow}
                    style={{
                      display: 'grid', gridTemplateColumns: '95px 1fr 1fr 75px 90px', gap: '0.5rem', alignItems: 'center',
                      padding: '0.55rem 0.65rem', borderRadius: '0.5rem',
                      backgroundColor: row.is_day_off ? '#fef2f2' : '#f8fafc', border: '1px solid #e2e8f0'
                    }}
                  >
                    <div style={{ fontWeight: '700', fontSize: '0.88rem' }}>{row.label}</div>
                    <input
                      type="time"
                      disabled={row.is_day_off}
                      value={row.shift_start}
                      onChange={(e) => handleWeeklyDraftChange(row.dow, 'shift_start', e.target.value)}
                      style={{ padding: '0.4rem', borderRadius: '0.35rem', border: '1px solid #cbd5e1' }}
                    />
                    <input
                      type="time"
                      disabled={row.is_day_off}
                      value={row.shift_end}
                      onChange={(e) => handleWeeklyDraftChange(row.dow, 'shift_end', e.target.value)}
                      style={{ padding: '0.4rem', borderRadius: '0.35rem', border: '1px solid #cbd5e1' }}
                    />
                    <input
                      type="number"
                      min="0"
                      max="120"
                      disabled={row.is_day_off}
                      value={row.grace_minutes}
                      onChange={(e) => handleWeeklyDraftChange(row.dow, 'grace_minutes', e.target.value)}
                      title="Grace minutes"
                      style={{ padding: '0.4rem', borderRadius: '0.35rem', border: '1px solid #cbd5e1' }}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: '600', color: row.is_day_off ? '#dc2626' : '#475569', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={row.is_day_off}
                        onChange={(e) => handleWeeklyDraftChange(row.dow, 'is_day_off', e.target.checked)}
                      />
                      Day Off
                    </label>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setWeeklyShiftModalEmp(null)}
                  style={{ padding: '0.6rem 1.1rem', backgroundColor: '#e2e8f0', color: '#1e293b', border: 'none', borderRadius: '0.45rem', fontWeight: '600', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{ padding: '0.6rem 1.25rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.45rem', fontWeight: '700', cursor: 'pointer' }}
                >
                  Save Weekly Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL 1: ADMIN PASSWORD UNLOCK PROMPT
         ========================================================= */}
      {pendingTab && !isAdminUnlocked && (
        <div
          onClick={() => setPendingTab(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', zIndex: 60 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: '#fff', padding: '2rem', borderRadius: '1rem', maxWidth: '380px', width: '100%', boxShadow: '0 15px 30px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
              <Lock size={22} color="#2563eb" />
              <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Admin Verification Required</h3>
            </div>
            <p style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '1.25rem' }}>
              Enter your alphanumeric & special-character Admin PIN to access management controls.
            </p>
            <form onSubmit={handlePinSubmit}>
              <div style={{ position: 'relative', marginBottom: '1rem' }}>
                <input
                  type={showPin ? 'text' : 'password'}
                  autoFocus
                  required
                  placeholder="Enter Admin PIN (default: Royal@2026)"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  style={{ width: '100%', padding: '0.7rem 2.5rem 0.7rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', boxSizing: 'border-box', fontSize: '0.95rem' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  style={{ position: 'absolute', right: '0.6rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                >
                  {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="submit" style={{ flex: 1, padding: '0.7rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.5rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                  <Unlock size={17} /> Unlock
                </button>
                <button type="button" onClick={() => setPendingTab(null)} style={{ padding: '0.7rem 1rem', backgroundColor: '#e2e8f0', color: '#1e293b', border: 'none', borderRadius: '0.5rem', fontWeight: '600', cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL 2: SMART PUNCH & BREAK REASON SELECTOR
         ========================================================= */}
      {activeEmployeeModal && (
        <div
          onClick={() => setActiveEmployeeModal(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', zIndex: 60 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: '#fff', padding: '1.75rem', borderRadius: '1rem', maxWidth: '430px', width: '100%', boxShadow: '0 15px 30px rgba(0,0,0,0.25)' }}>
            <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '0.85rem', marginBottom: '1rem' }}>
              <h3 style={{ margin: '0 0 0.2rem 0', fontSize: '1.25rem' }}>{activeEmployeeModal.employee.name}</h3>
              <div style={{ fontSize: '0.85rem', color: '#64748b' }}>
                {activeEmployeeModal.employee.role} • Today Shift:{' '}
                {activeEmployeeModal.todayShift?.is_day_off
                  ? 'Day Off'
                  : `${(activeEmployeeModal.todayShift?.shift_start || '09:00').slice(0, 5)} – ${(activeEmployeeModal.todayShift?.shift_end || '18:00').slice(0, 5)}`}
              </div>
            </div>

            {!activeEmployeeModal.attendance && (
              <div>
                <p style={{ fontSize: '0.9rem', color: '#334155', marginBottom: '1rem' }}>
                  Ready to start your shift for today?
                </p>
                <button
                  onClick={() => handleAttendanceAction('CLOCK_IN')}
                  disabled={loading}
                  style={{ width: '100%', padding: '0.85rem', backgroundColor: '#16a34a', color: '#fff', border: 'none', borderRadius: '0.6rem', fontSize: '1rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                >
                  <Play size={19} /> Clock In Now
                </button>
              </div>
            )}

            {activeEmployeeModal.attendance && !activeEmployeeModal.attendance.clock_out && activeEmployeeModal.openBreak && (
              <div>
                <div style={{ padding: '0.85rem', backgroundColor: '#fef3c7', borderRadius: '0.6rem', color: '#92400e', fontSize: '0.9rem', marginBottom: '1rem' }}>
                  Currently on <strong>{activeEmployeeModal.openBreak.reason}</strong> break since{' '}
                  {new Date(activeEmployeeModal.openBreak.break_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <button
                    onClick={() => handleAttendanceAction('END_BREAK')}
                    disabled={loading}
                    style={{ width: '100%', padding: '0.85rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.6rem', fontSize: '0.95rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                  >
                    <Coffee size={18} /> End Break & Resume Duty
                  </button>
                  <button
                    onClick={() => handleAttendanceAction('CLOCK_OUT')}
                    disabled={loading}
                    style={{ width: '100%', padding: '0.75rem', backgroundColor: '#dc2626', color: '#fff', border: 'none', borderRadius: '0.6rem', fontSize: '0.9rem', fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                  >
                    <Square size={17} /> End Shift & Clock Out
                  </button>
                </div>
              </div>
            )}

            {activeEmployeeModal.attendance && !activeEmployeeModal.attendance.clock_out && !activeEmployeeModal.openBreak && (
              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: '700', color: '#334155', marginBottom: '0.55rem' }}>
                  Going on a break? Select reason:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.9rem' }}>
                  {BREAK_REASONS.map((r) => {
                    const Icon = r.icon;
                    const selected = selectedBreakReason === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedBreakReason(r.id)}
                        style={{
                          padding: '0.65rem', borderRadius: '0.55rem', cursor: 'pointer', textAlign: 'left',
                          border: selected ? `2px solid ${r.color}` : '1px solid #cbd5e1',
                          backgroundColor: selected ? r.bg : '#ffffff'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: '700', fontSize: '0.85rem', color: r.color }}>
                          <Icon size={16} /> {r.label}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '0.15rem' }}>{r.tag}</div>
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <button
                    onClick={() => handleAttendanceAction('START_BREAK')}
                    disabled={loading}
                    style={{ width: '100%', padding: '0.8rem', backgroundColor: '#d97706', color: '#fff', border: 'none', borderRadius: '0.6rem', fontSize: '0.95rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}
                  >
                    <Coffee size={18} /> Start {selectedBreakReason} Break
                  </button>
                  <button
                    onClick={() => handleAttendanceAction('CLOCK_OUT')}
                    disabled={loading}
                    style={{ width: '100%', padding: '0.8rem', backgroundColor: '#dc2626', color: '#fff', border: 'none', borderRadius: '0.6rem', fontSize: '0.95rem', fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}
                  >
                    <Square size={17} /> Clock Out (End Shift)
                  </button>
                </div>
              </div>
            )}

            {activeEmployeeModal.attendance && activeEmployeeModal.attendance.clock_out && (
              <div style={{ padding: '0.9rem', backgroundColor: '#f1f5f9', borderRadius: '0.6rem', color: '#334155', fontSize: '0.9rem' }}>
                Shift completed for today. Clocked out at{' '}
                <strong>{new Date(activeEmployeeModal.attendance.clock_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>.
              </div>
            )}

            <button
              onClick={() => setActiveEmployeeModal(null)}
              style={{ width: '100%', marginTop: '0.85rem', padding: '0.55rem', backgroundColor: 'transparent', color: '#64748b', border: '1px solid #e2e8f0', borderRadius: '0.5rem', cursor: 'pointer', fontWeight: '600' }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL 3: PRINTABLE QR BADGE WITH EMPLOYEE NAME
         ========================================================= */}
      {selectedQrEmp && (
        <div
          onClick={() => setSelectedQrEmp(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', zIndex: 60 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: '#fff', padding: '2rem', borderRadius: '1rem', maxWidth: '340px', width: '100%', textAlign: 'center' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#2563eb', letterSpacing: '0.08em' }}>ROYAL STORE STAFF ID</div>
            <h3 style={{ margin: '0.25rem 0', fontSize: '1.35rem', color: '#0f172a' }}>{selectedQrEmp.name}</h3>
            <p style={{ margin: '0 0 1.2rem 0', fontSize: '0.88rem', color: '#64748b' }}>{selectedQrEmp.role}</p>
            <div style={{ padding: '1rem', border: '2px solid #e2e8f0', borderRadius: '0.75rem', display: 'inline-block' }}>
              <QRCodeCanvas id="emp-qr-canvas" value={selectedQrEmp.qr_code || String(selectedQrEmp.id)} size={200} />
            </div>
            <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '0.75rem' }}>
              Default Shift: {(selectedQrEmp.shift_start || '09:00').slice(0, 5)} – {(selectedQrEmp.shift_end || '18:00').slice(0, 5)}
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', marginTop: '1.25rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  const qrCanvas = document.getElementById('emp-qr-canvas');
                  if (!qrCanvas) return;

                  const cardCanvas = document.createElement('canvas');
                  cardCanvas.width = 440;
                  cardCanvas.height = 560;
                  const ctx = cardCanvas.getContext('2d');

                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, cardCanvas.width, cardCanvas.height);
                  ctx.strokeStyle = '#cbd5e1';
                  ctx.lineWidth = 4;
                  ctx.strokeRect(10, 10, cardCanvas.width - 20, cardCanvas.height - 20);

                  ctx.fillStyle = '#2563eb';
                  ctx.font = 'bold 15px sans-serif';
                  ctx.textAlign = 'center';
                  ctx.fillText('ROYAL STORE STAFF ID', cardCanvas.width / 2, 52);

                  ctx.fillStyle = '#0f172a';
                  ctx.font = 'bold 30px sans-serif';
                  ctx.fillText(selectedQrEmp.name || 'Employee', cardCanvas.width / 2, 94);

                  ctx.fillStyle = '#64748b';
                  ctx.font = '500 18px sans-serif';
                  ctx.fillText(selectedQrEmp.role || 'Staff', cardCanvas.width / 2, 126);

                  const qrSize = 240;
                  const qrX = (cardCanvas.width - qrSize) / 2;
                  const qrY = 152;
                  ctx.strokeStyle = '#e2e8f0';
                  ctx.lineWidth = 3;
                  ctx.strokeRect(qrX - 14, qrY - 14, qrSize + 28, qrSize + 28);
                  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

                  const shiftStart = (selectedQrEmp.shift_start || '09:00').slice(0, 5);
                  const shiftEnd = (selectedQrEmp.shift_end || '18:00').slice(0, 5);
                  ctx.fillStyle = '#64748b';
                  ctx.font = '500 18px sans-serif';
                  ctx.fillText(`Default Shift: ${shiftStart} – ${shiftEnd}`, cardCanvas.width / 2, 452);

                  const link = document.createElement('a');
                  link.href = cardCanvas.toDataURL('image/png');
                  link.download = `${(selectedQrEmp.name || 'Employee').replace(/\s+/g, '_')}_Staff_Card.png`;
                  link.click();
                }}
                style={{ padding: '0.6rem 1rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.4rem', fontWeight: '600', cursor: 'pointer' }}
              >
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => setSelectedQrEmp(null)}
                style={{ padding: '0.6rem 1rem', backgroundColor: '#e2e8f0', color: '#1e293b', border: 'none', borderRadius: '0.4rem', fontWeight: '600', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL 4: ADMIN MANUAL PUNCH / EDIT PAST TIMING MODAL
         ========================================================= */}
      {overrideModal && (
        <div
          onClick={() => setOverrideModal(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', zIndex: 60 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: '#fff', padding: '1.75rem', borderRadius: '1rem', maxWidth: '400px', width: '100%' }}>
            <h3 style={{ margin: '0 0 1rem 0' }}>Edit / Manual Attendance Timing</h3>
            <form onSubmit={handleSaveManualOverride} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.25rem' }}>Employee</label>
                <select value={overrideModal.employeeId} onChange={(e) => setOverrideModal({ ...overrideModal, employeeId: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1' }}>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.25rem' }}>Date</label>
                <input type="date" value={overrideModal.date} onChange={(e) => setOverrideModal({ ...overrideModal, date: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.25rem' }}>Clock In</label>
                  <input type="time" value={overrideModal.clockInTime} onChange={(e) => setOverrideModal({ ...overrideModal, clockInTime: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.25rem' }}>Clock Out</label>
                  <input type="time" value={overrideModal.clockOutTime} onChange={(e) => setOverrideModal({ ...overrideModal, clockOutTime: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', marginBottom: '0.25rem' }}>Status</label>
                <select value={overrideModal.status} onChange={(e) => setOverrideModal({ ...overrideModal, status: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1' }}>
                  <option value="Present">Present</option>
                  <option value="Late">Late</option>
                  <option value="Half Day">Half Day</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Absent">Absent</option>
                </select>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                <button type="submit" disabled={loading} style={{ flex: 1, padding: '0.65rem', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.4rem', fontWeight: '700', cursor: 'pointer' }}>Save Record</button>
                <button type="button" onClick={() => setOverrideModal(null)} style={{ padding: '0.65rem 1rem', backgroundColor: '#e2e8f0', border: 'none', borderRadius: '0.4rem', fontWeight: '600', cursor: 'pointer' }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}