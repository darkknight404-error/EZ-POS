import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Delete,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Upload,
  User as UserIcon,
  Wifi,
  X,
} from 'lucide-react';
import jsQR from 'jsqr';
import { usePOS } from '../context/POSContext';
import { WifiStatusBadge } from '../hooks/usePWAInstall';
import { BusinessType, User, UserRole } from '../types/pos';
import { BUSINESS_PROFILES } from '../utils/businessMode';
import {
  getDefaultServerOrigin,
  parseClientJoinUrl,
} from '../utils/clientServerSync';
import { uid } from '../utils/format';
import { APP_VERSION } from '../utils/version';
import { AttendanceCaptureModal } from './AttendanceCaptureModal';
import { PercetakanLogoMark } from './PercetakanLogoMark';

export const LoginScreen: React.FC = () => {
  const {
    state,
    registerOwnerAccount,
    loginWithCredentials,
    logoutAccount,
    resetUserPassword,
    unlockWithPin,
    upsertUser,
    getUserTodayAttendance,
    clientServerConfig,
    clientServerStatus,
    updateClientServerConfig,
    connectAsClient,
    firebaseUser,
    cloudSyncStatus,
    cloudSyncError,
    signInCloudGoogle,
    signOutCloudGoogle,
    syncNowToCloud,
    notify,
  } = usePOS();

  const activeUsers = state.users.filter((u) => u.active);
  const hasRegisteredUsers = state.users.length > 0;

  // Auth mode: selalu mulai langsung di halaman Login
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  // Registration Form State (Fresh Install / New Outlet)
  const [regForm, setRegForm] = useState({
    outletName: '',
    businessType: 'fnb' as BusinessType,
    ownerName: '',
    username: '',
    password: '',
    pin: '0000',
    phone: '',
  });
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regError, setRegError] = useState('');

  // Login Form State
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Two-step Profile Selection -> PIN Verification & Absensi State
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [profileSearch, setProfileSearch] = useState('');
  const [step2Tab, setStep2Tab] = useState<'pos' | 'absensi'>('pos');
  const [liveNow, setLiveNow] = useState(() => new Date());
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '']);
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState('');
  const pinSubmitTimerRef = useRef<number | null>(null);
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [attendanceNote, setAttendanceNote] = useState('');
  const [attendanceTarget, setAttendanceTarget] = useState<{
    user: User;
    mode: 'clock_in' | 'clock_out';
  } | null>(null);

  // Quick Add POS User Modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    username: '',
    password: '',
    pin: '1234',
    role: 'kasir' as UserRole,
  });

  // Client Mode Pairing Modal (Scan QR or Enter Auth Code)
  const [showClientModal, setShowClientModal] = useState(false);

  // Forgot Password Modal
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  const selectedProfile = selectedProfileId
    ? activeUsers.find((u) => u.id === selectedProfileId) || null
    : null;

  const formatShortTime = (iso?: string) => {
    if (!iso) return '-';
    return new Date(iso).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const res = loginWithCredentials(username, password);
    if (!res.ok) {
      setLoginError(res.error || 'Username atau password salah.');
      return;
    }
    setSelectedProfileId(null);
    setPinDigits(['', '', '', '']);
    setPinError('');
    notify('Login berhasil. Silakan pilih user POS yang bertugas.', 'success');
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    const res = registerOwnerAccount(regForm);
    if (!res.ok) {
      setRegError(res.error || 'Pendaftaran gagal.');
      return;
    }
    notify(`Akun usaha baru "${regForm.outletName.trim()}" berhasil dibuat!`, 'success');
    setRegForm({
      outletName: '',
      businessType: 'fnb',
      ownerName: '',
      username: '',
      password: '',
      pin: '0000',
      phone: '',
    });
  };

  const submitPinCheck = (digits: string[]) => {
    if (!selectedProfile) return;
    if (pinSubmitTimerRef.current) {
      window.clearTimeout(pinSubmitTimerRef.current);
      pinSubmitTimerRef.current = null;
    }
    const pin = digits.join('');
    if (pin.length < 4) {
      const msg = 'Masukkan lengkap 4 digit PIN kasir.';
      setPinError(msg);
      notify(msg, 'error');
      return;
    }
    const res = unlockWithPin(selectedProfile.id, pin);
    if (!res.ok) {
      const msg = res.error || 'PIN 4 digit salah. Silakan coba lagi.';
      setPinError(msg);
      setPinDigits(['', '', '', '']);
      notify(msg, 'error');
    } else {
      notify(`Selamat bertugas, ${selectedProfile.name}! Jangan lupa klik Absensi.`, 'success');
    }
  };

  const handleKeypadPress = (digit: string) => {
    const nextIdx = pinDigits.findIndex((d) => !d);
    if (nextIdx === -1) return;
    const next = [...pinDigits];
    next[nextIdx] = digit;
    setPinDigits(next);
    setPinError('');
    if (nextIdx === 3) {
      if (pinSubmitTimerRef.current) {
        window.clearTimeout(pinSubmitTimerRef.current);
      }
      pinSubmitTimerRef.current = window.setTimeout(() => submitPinCheck(next), 80);
    }
  };

  const handleKeypadBackspace = () => {
    if (pinSubmitTimerRef.current) {
      window.clearTimeout(pinSubmitTimerRef.current);
      pinSubmitTimerRef.current = null;
    }
    const filledIndices = pinDigits
      .map((d, i) => (d ? i : -1))
      .filter((i) => i >= 0);
    if (filledIndices.length === 0) return;
    const lastIdx = filledIndices[filledIndices.length - 1];
    const next = [...pinDigits];
    next[lastIdx] = '';
    setPinDigits(next);
    setPinError('');
  };

  useEffect(() => {
    if (!state.accountSessionActive) return;
    const timer = window.setInterval(() => setLiveNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [state.accountSessionActive]);

  // Tetap dukung keyboard fisik PC/laptop tanpa memicu soft keyboard di HP/tablet
  useEffect(() => {
    const selectedIsAttendanceOnly = Boolean(
      selectedProfile &&
        (selectedProfile.role === 'absensi' || selectedProfile.permissions?.attendanceOnly)
    );
    if (
      !state.accountSessionActive ||
      !selectedProfile ||
      selectedIsAttendanceOnly ||
      step2Tab !== 'pos' ||
      showAttendanceModal ||
      showAddUser ||
      Boolean(attendanceTarget)
    ) {
      return;
    }
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleKeypadPress(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleKeypadBackspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        submitPinCheck(pinDigits);
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  });

  const handleCreateUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isAttendanceOnly = newUserForm.role === 'absensi';
    if (!newUserForm.name.trim()) {
      notify('Nama user wajib diisi.', 'error');
      return;
    }

    let finalUsername = newUserForm.username.trim();
    let finalPassword = newUserForm.password;
    let finalPin = newUserForm.pin;

    if (isAttendanceOnly) {
      if (!finalUsername) {
        const slug = newUserForm.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '')
          .slice(0, 10);
        finalUsername = `${slug || 'staff'}_${Math.random().toString(36).slice(2, 6)}`;
      }
      if (!finalPassword) {
        finalPassword = Math.random().toString(36).slice(2, 10);
      }
      if (!/^\d{4}$/.test(finalPin)) {
        finalPin = '0000';
      }
    } else {
      if (!finalUsername || !finalPassword) {
        notify('Lengkapi nama, username, dan password.', 'error');
        return;
      }
      if (!/^\d{4}$/.test(finalPin)) {
        notify('PIN harus 4 digit angka.', 'error');
        return;
      }
    }

    const duplicate = state.users.some(
      (u) => u.username.toLowerCase() === finalUsername.toLowerCase()
    );
    if (duplicate) {
      notify('Username sudah digunakan.', 'error');
      return;
    }

    const isOwner = newUserForm.role === 'owner';
    const created: User = {
      id: uid('usr'),
      name: newUserForm.name.trim(),
      username: finalUsername,
      password: finalPassword,
      pin: finalPin,
      role: newUserForm.role,
      active: true,
      permissions: {
        canAccessBackOffice: isOwner,
        canVoidWithoutOtp: isOwner,
        canEditSavedOrderWithoutOtp: isOwner,
        canManageProducts: isOwner,
        canViewReports: !isAttendanceOnly,
        canManageExpenses: !isAttendanceOnly,
        canGiveDiscount: !isAttendanceOnly,
        hideOrderTotal: false,
        canViewBackOfficeLink: isOwner,
        attendanceOnly: isAttendanceOnly,
      },
    };
    upsertUser(created);
    if (!isAttendanceOnly) {
      setSelectedProfileId(created.id);
    }
    setNewUserForm({ name: '', username: '', password: '', pin: '1234', role: 'kasir' });
    setShowAddUser(false);
  };

  const getInitials = (name: string) =>
    name
      .split(' ')
      .map((w) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

  // SCREEN 2: Two-Step Pilih Pengguna -> Split Profile/PIN & Absensi (Tablet/Laptop) + Stack (Mobile)
  if (state.accountSessionActive) {
    const posUsers = activeUsers.filter(
      (u) => u.role !== 'absensi' && !u.permissions?.attendanceOnly
    );
    const attendanceOnlyUsers = activeUsers.filter(
      (u) => u.role === 'absensi' || Boolean(u.permissions?.attendanceOnly)
    );
    const searchQuery = profileSearch.trim().toLowerCase();
    const filteredPosUsers = searchQuery
      ? posUsers.filter(
          (u) =>
            u.name.toLowerCase().includes(searchQuery) ||
            u.username.toLowerCase().includes(searchQuery)
        )
      : posUsers;
    const filteredAttendanceUsers = searchQuery
      ? attendanceOnlyUsers.filter(
          (u) =>
            u.name.toLowerCase().includes(searchQuery) ||
            u.username.toLowerCase().includes(searchQuery)
        )
      : attendanceOnlyUsers;

    const selectedAtt = selectedProfile ? getUserTodayAttendance(selectedProfile.id) : undefined;
    const selectedIsAttendanceOnly = Boolean(
      selectedProfile &&
        (selectedProfile.role === 'absensi' || selectedProfile.permissions?.attendanceOnly)
    );
    const effectiveStep2Tab: 'pos' | 'absensi' = selectedIsAttendanceOnly ? 'absensi' : step2Tab;
    const formattedDigitalClock = liveNow
      .toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
      .replace(/\./g, ':');
    const formattedTodayDate = liveNow.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    if (!selectedProfile) {
      /* STEP 1: FULL-SCREEN PILIH PENGGUNA (HEADER TETAP DI ATAS, HANYA USER YANG SCROLL) */
      return (
        <div className="relative h-dvh w-full bg-white flex flex-col overflow-hidden">
          {/* Subtle Ambient Blue Glows for Frosted Glass Effect */}
          <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
            <div className="absolute -top-28 left-1/2 -translate-x-1/2 w-[560px] h-[340px] rounded-full bg-blue-100/75 blur-3xl" />
            <div className="absolute top-1/3 -left-24 w-[360px] h-[360px] rounded-full bg-sky-100/65 blur-3xl" />
            <div className="absolute bottom-0 -right-24 w-[400px] h-[400px] rounded-full bg-blue-100/60 blur-3xl" />
          </div>

          {/* Pinned Top Header (Logo + Pilih Pengguna + Cari Pengguna + Log Out — Tidak Ikut Scroll) */}
          <div className="relative z-10 shrink-0 w-full bg-white/65 backdrop-blur-md border-b border-blue-100/70 px-4 sm:px-8 pt-3 sm:pt-4 pb-3.5">
            <div className="w-full max-w-5xl mx-auto relative flex items-center justify-center min-h-[38px]">
              <div className="inline-flex items-center justify-center gap-2 select-none">
                {state.settings.outletLogo && state.settings.showLogoInApp !== false ? (
                  <>
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white border border-blue-200/80 flex items-center justify-center overflow-hidden p-1 shadow-xs">
                      <img
                        src={state.settings.outletLogo}
                        alt={state.settings.outletName}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <span className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900">
                      {state.settings.outletName}
                    </span>
                  </>
                ) : state.settings.businessType === 'percetakan' ? (
                  <>
                    <PercetakanLogoMark className="w-7 h-7 shrink-0" />
                    <span className="text-lg sm:text-xl font-black tracking-tight text-[#1d5bd6]">
                      EZ POS
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl font-black tracking-tight text-[#1d5bd6]">
                      EZ
                    </span>
                    <span className="rounded-full border border-[#1d5bd6]/30 bg-blue-50/80 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:text-xs font-extrabold tracking-wider text-[#1d5bd6]">
                      POS
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={logoutAccount}
                className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 backdrop-blur-md hover:bg-red-50/90 hover:border-red-200 px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-red-600 shadow-xs transition min-h-[36px]"
                title="Keluar dari akun outlet"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Log Out</span>
              </button>
            </div>

            <div className="w-full max-w-lg mx-auto flex flex-col items-center text-center gap-2 mt-1.5">
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900">
                Pilih Pengguna
              </h2>

              {/* Search Box */}
              <div className="relative w-full">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={profileSearch}
                  onChange={(e) => setProfileSearch(e.target.value)}
                  placeholder="Cari pengguna..."
                  className="w-full rounded-xl border border-slate-200/90 bg-white/80 backdrop-blur-md focus:bg-white pl-10 pr-10 py-2 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                />
                {profileSearch && (
                  <button
                    type="button"
                    onClick={() => setProfileSearch('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full bg-slate-200/80 text-slate-600 hover:bg-slate-300 hover:text-slate-900 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Scrollable User Grid Only */}
          <div className="relative z-10 flex-1 min-h-0 w-full overflow-y-auto pos-scroll px-4 sm:px-8 py-4 sm:py-6">
            <div className="w-full max-w-2xl mx-auto flex flex-col items-center gap-6">
              {/* POS Users 3-Column Centered Grid (Glass Cards on White EZ POS Background) */}
              {filteredPosUsers.length === 0 ? (
                <div className="w-full rounded-2xl border border-dashed border-slate-300/80 bg-white/60 backdrop-blur-md py-10 text-center text-sm text-slate-500">
                  Tidak ada user POS yang cocok dengan pencarian.
                </div>
              ) : (
                <div className="w-full grid grid-cols-2 sm:grid-cols-3 gap-3.5 sm:gap-4">
                  {filteredPosUsers.map((u) => {
                    const att = getUserTodayAttendance(u.id);
                    const attText = att
                      ? att.clockOutAt
                        ? `Pulang ${formatShortTime(att.clockOutAt)}`
                        : `Masuk ${formatShortTime(att.clockInAt)}${
                            att.isLate ? ` · Telat ${att.lateMinutes || 0}m` : ''
                          }`
                      : 'Belum absen';
                    const attColor = att
                      ? att.clockOutAt
                        ? 'text-slate-400'
                        : att.isLate
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                      : 'text-slate-400';

                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setSelectedProfileId(u.id);
                          setStep2Tab('pos');
                          setPinDigits(['', '', '', '']);
                          setPinError('');
                        }}
                        className="group rounded-2xl bg-white/80 hover:bg-white border border-blue-200/70 hover:border-[#1d5bd6] shadow-[0_8px_24px_-10px_rgba(29,91,214,0.16)] hover:shadow-[0_14px_30px_-10px_rgba(29,91,214,0.28)] p-4 sm:p-5 flex flex-col items-center justify-center text-center gap-3 transition-colors min-h-[152px] sm:min-h-[164px]"
                      >
                        <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full bg-gradient-to-br from-[#1d5bd6] to-[#1546ad] text-white font-extrabold text-lg sm:text-xl flex items-center justify-center shrink-0 shadow-md overflow-hidden ring-4 ring-blue-100/90 group-hover:scale-105 transition">
                          {u.photoUrl ? (
                            <img
                              src={u.photoUrl}
                              alt={u.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            getInitials(u.name)
                          )}
                        </div>
                        <div className="min-w-0 w-full space-y-0.5">
                          <p className="text-sm font-bold text-slate-900 truncate">{u.name}</p>
                          <p className="text-[11px] font-medium text-[#1d5bd6]/85 truncate">
                            {u.role === 'owner' ? 'Owner' : 'Kasir'}
                          </p>
                          <p className={`text-[11px] font-medium font-mono-num truncate ${attColor}`}>
                            {attText}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Non-POS Attendance-Only Staff Grid */}
              {filteredAttendanceUsers.length > 0 && (
                <div className="w-full pt-4 border-t border-slate-200/70 space-y-3 pb-4">
                  <div className="text-center">
                    <h3 className="text-sm font-bold text-slate-800">Absensi Staff (Non-POS)</h3>
                    <p className="text-xs text-slate-500">
                      Pilih nama staff untuk absensi foto &amp; sesi shift
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 sm:gap-4">
                    {filteredAttendanceUsers.map((u) => {
                      const att = getUserTodayAttendance(u.id);
                      const attText = att
                        ? att.clockOutAt
                          ? `Pulang ${formatShortTime(att.clockOutAt)}`
                          : `Masuk ${formatShortTime(att.clockInAt)}${
                              att.isLate ? ` · Telat ${att.lateMinutes || 0}m` : ''
                            }`
                        : 'Belum absen';
                      const attColor = att
                        ? att.clockOutAt
                          ? 'text-slate-400'
                          : att.isLate
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                        : 'text-slate-400';

                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedProfileId(u.id);
                            setStep2Tab('absensi');
                            setPinDigits(['', '', '', '']);
                            setPinError('');
                          }}
                          className="group rounded-2xl bg-white/80 hover:bg-white border border-slate-200/85 hover:border-[#1d5bd6] shadow-[0_8px_24px_-10px_rgba(15,23,42,0.12)] hover:shadow-[0_14px_30px_-10px_rgba(29,91,214,0.24)] p-4 flex flex-col items-center justify-center text-center gap-2.5 transition-colors min-h-[144px]"
                        >
                          <div className="w-14 h-14 rounded-full bg-slate-700 text-white font-extrabold text-sm flex items-center justify-center shrink-0 shadow-sm overflow-hidden ring-4 ring-slate-100 group-hover:scale-105 transition">
                            {u.photoUrl ? (
                              <img
                                src={u.photoUrl}
                                alt={u.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              getInitials(u.name)
                            )}
                          </div>
                          <div className="min-w-0 w-full space-y-0.5">
                            <p className="text-sm font-bold text-slate-900 truncate">{u.name}</p>
                            <p className="text-[11px] font-medium text-slate-500 truncate">
                              Hanya Absensi
                            </p>
                            <p className={`text-[11px] font-medium font-mono-num truncate ${attColor}`}>
                              {attText}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="relative h-dvh w-full bg-white flex flex-col overflow-y-auto overflow-x-hidden pos-scroll">
        {/* Subtle Ambient Blue Glows */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -top-28 -left-20 w-[460px] h-[460px] rounded-full bg-blue-100/75 blur-3xl" />
          <div className="absolute top-1/3 right-1/4 w-[420px] h-[420px] rounded-full bg-sky-100/60 blur-3xl" />
          <div className="absolute -bottom-24 -right-16 w-[480px] h-[480px] rounded-full bg-blue-100/65 blur-3xl" />
        </div>

        {effectiveStep2Tab === 'pos' ? (
          /* STEP 2A: FULL-SCREEN POS PIN SCREEN */
          <div className="relative z-10 flex-1 w-full min-h-full grid grid-cols-1 md:grid-cols-12">
            {/* LEFT PANEL: Switcher + Profil Kasir + Ganti Pengguna + 4-Box PIN */}
            <div className="md:col-span-5 bg-white/80 md:border-r border-b md:border-b-0 border-blue-200/60 p-5 sm:p-7 lg:p-10 flex flex-col justify-between gap-6">
              {/* Top Mode Switcher: POS | Absensi */}
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center p-1 rounded-full bg-white/75 backdrop-blur-md border border-blue-200/70 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setStep2Tab('pos')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#1d5bd6] text-white px-4 py-1.5 text-xs font-bold shadow-xs transition"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>POS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep2Tab('absensi')}
                    className="inline-flex items-center gap-1.5 rounded-full text-slate-600 hover:text-slate-900 px-4 py-1.5 text-xs font-bold transition"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Absensi</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    title={showPin ? 'Sembunyikan PIN' : 'Lihat PIN'}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white/75 backdrop-blur-md hover:border-[#1d5bd6]/50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition"
                  >
                    {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{showPin ? 'Tutup' : 'Lihat'}</span>
                  </button>
                  <WifiStatusBadge variant="light" />
                </div>
              </div>

              {/* Center Profile Info */}
              <div className="flex flex-col items-center text-center gap-3.5 py-2">
                <div className="w-24 h-24 md:w-32 md:h-32 rounded-full bg-gradient-to-br from-[#1d5bd6] to-[#1546ad] text-white font-extrabold text-2xl md:text-4xl flex items-center justify-center shadow-lg ring-4 ring-blue-100/90 overflow-hidden">
                  {selectedProfile.photoUrl ? (
                    <img
                      src={selectedProfile.photoUrl}
                      alt={selectedProfile.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    getInitials(selectedProfile.name)
                  )}
                </div>

                <div className="space-y-0.5 max-w-full">
                  <h2 className="text-xl md:text-2xl font-extrabold text-slate-900 truncate">
                    {selectedProfile.name}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500">
                    {selectedProfile.role === 'owner' ? 'Owner / Admin' : 'Kasir'} · @
                    {selectedProfile.username}
                  </p>
                  {selectedAtt && (
                    <p
                      className={`text-xs font-mono-num font-semibold pt-0.5 ${
                        selectedAtt.clockOutAt
                          ? 'text-slate-500'
                          : selectedAtt.isLate
                          ? 'text-red-600'
                          : 'text-emerald-600'
                      }`}
                    >
                      {selectedAtt.clockOutAt
                        ? `Pulang ${formatShortTime(selectedAtt.clockOutAt)}`
                        : `Masuk ${formatShortTime(selectedAtt.clockInAt)}${
                            selectedAtt.isLate ? ` · Telat ${selectedAtt.lateMinutes || 0}m` : ''
                          }`}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedProfileId(null);
                    setPinDigits(['', '', '', '']);
                    setPinError('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white/75 backdrop-blur-md hover:bg-white hover:border-[#1d5bd6] hover:text-[#1d5bd6] px-4 py-2 text-xs font-bold text-slate-700 shadow-xs transition min-h-[38px]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Ganti Pengguna</span>
                </button>
              </div>

              {/* Bottom 4-Box PIN Display */}
              <div className="space-y-2.5 text-center">
                <p className="text-xs font-semibold text-slate-600">
                  Masukkan 4 digit PIN untuk melanjutkan
                </p>
                {pinError && (
                  <div
                    role="alert"
                    className="inline-flex items-center justify-center gap-1.5 w-full text-xs font-bold text-red-700 bg-red-50/90 backdrop-blur-md border border-red-300 rounded-xl py-2 px-3 shadow-2xs"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{pinError}</span>
                  </div>
                )}
                <div className="flex items-center justify-center gap-2.5 sm:gap-3.5">
                  {pinDigits.map((digit, idx) => {
                    const activeIdx = pinDigits.findIndex((d) => !d);
                    const isActive = idx === activeIdx;
                    return (
                      <div
                        key={idx}
                        aria-label={`Digit PIN ${idx + 1}`}
                        className={`w-13 h-15 md:w-16 md:h-16 rounded-2xl border-2 flex items-center justify-center text-2xl font-extrabold font-mono-num transition-colors select-none ${
                          pinError
                            ? 'bg-red-50/90 border-red-400 text-red-700'
                            : digit
                            ? 'bg-white border-[#1d5bd6] text-slate-900 shadow-sm'
                            : isActive
                            ? 'bg-blue-50/85 border-[#1d5bd6]/75 text-slate-400'
                            : 'bg-white/80 border-blue-200/75 text-slate-400'
                        }`}
                      >
                        {digit ? (showPin ? digit : '•') : ''}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* RIGHT PANEL: Full-Height Glass Touch Keypad + Submit */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitPinCheck(pinDigits);
              }}
              className="md:col-span-7 bg-white/30 backdrop-blur-md p-5 sm:p-7 lg:p-10 flex flex-col justify-between gap-4"
            >
              <div className="grid grid-cols-3 gap-3 md:gap-4 flex-1">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleKeypadPress(num)}
                    className="min-h-[58px] md:min-h-[84px] rounded-2xl border border-blue-200/75 bg-white/85 hover:bg-white hover:border-[#1d5bd6] active:scale-[0.98] shadow-[0_8px_22px_-10px_rgba(29,91,214,0.14)] hover:shadow-[0_12px_26px_-10px_rgba(29,91,214,0.24)] text-2xl md:text-3xl font-bold font-mono-num text-slate-800 transition"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPinDigits(['', '', '', '']);
                    setPinError('');
                  }}
                  className="min-h-[58px] md:min-h-[84px] rounded-2xl border border-slate-200/85 bg-slate-100/85 hover:bg-slate-200/90 active:scale-[0.98] shadow-xs text-xs sm:text-sm font-bold text-slate-700 transition"
                >
                  Hapus
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadPress('0')}
                  className="min-h-[58px] md:min-h-[84px] rounded-2xl border border-blue-200/75 bg-white/85 hover:bg-white hover:border-[#1d5bd6] active:scale-[0.98] shadow-[0_8px_22px_-10px_rgba(29,91,214,0.14)] hover:shadow-[0_12px_26px_-10px_rgba(29,91,214,0.24)] text-2xl md:text-3xl font-bold font-mono-num text-slate-800 transition"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleKeypadBackspace}
                  className="min-h-[58px] md:min-h-[84px] rounded-2xl border border-slate-200/85 bg-slate-100/85 hover:bg-slate-200/90 active:scale-[0.98] shadow-xs flex items-center justify-center text-slate-700 transition"
                  aria-label="Hapus 1 digit"
                >
                  <Delete className="w-5 h-5 md:w-6 md:h-6" />
                </button>
              </div>

              {pinError && (
                <div
                  role="alert"
                  className="hidden md:flex items-center gap-2 rounded-xl bg-red-50/90 backdrop-blur-md border border-red-300 px-3.5 py-2 text-xs font-bold text-red-700"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{pinError}</span>
                </div>
              )}

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] hover:from-[#1749b0] hover:to-[#113a91] active:scale-[0.99] text-white px-6 py-4 text-sm sm:text-base font-bold shadow-lg shadow-blue-600/20 transition min-h-[54px]"
              >
                <span>Masuk POS</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        ) : (
          /* STEP 2B: FULL-SCREEN ABSENSI VIEW */
          <div className="relative z-10 flex-1 w-full min-h-full flex flex-col">
            {/* Top Header Bar */}
            <div className="bg-[#1d5bd6]/90 backdrop-blur-xl border-b border-white/15 text-white px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 shadow-xs">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIsAttendanceOnly) {
                      setSelectedProfileId(null);
                    } else {
                      setStep2Tab('pos');
                    }
                  }}
                  className="p-1.5 rounded-lg hover:bg-white/15 transition"
                  aria-label="Kembali"
                  title="Kembali"
                >
                  <X className="w-5 h-5" />
                </button>
                <h2 className="text-sm sm:text-base font-bold">Absensi</h2>
              </div>

              <div className="flex items-center gap-2">
                {!selectedIsAttendanceOnly && (
                  <div className="inline-flex items-center p-0.5 rounded-full bg-white/15">
                    <button
                      type="button"
                      onClick={() => setStep2Tab('pos')}
                      className="rounded-full text-white/90 hover:text-white px-3 py-1 text-xs font-bold transition"
                    >
                      POS
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep2Tab('absensi')}
                      className="rounded-full bg-white text-[#1d5bd6] px-3 py-1 text-xs font-bold shadow-2xs transition"
                    >
                      Absensi
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProfileId(null);
                    setPinDigits(['', '', '', '']);
                    setPinError('');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-bold transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Ganti Pengguna</span>
                </button>
              </div>
            </div>

            {/* Split Body */}
            <div className="flex-1 p-4 sm:p-6 lg:p-8 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 items-stretch">
              {/* Left Glass Card: Greeting + Digital Clock + Status */}
              <div className="rounded-3xl bg-white/70 backdrop-blur-xl border border-blue-200/60 shadow-[0_8px_24px_-10px_rgba(29,91,214,0.14)] p-6 sm:p-8 flex flex-col items-center justify-center text-center gap-3 min-h-[240px]">
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#1d5bd6] to-[#1546ad] text-white font-extrabold text-xl flex items-center justify-center overflow-hidden shadow-md ring-4 ring-blue-100/90">
                  {selectedProfile.photoUrl ? (
                    <img
                      src={selectedProfile.photoUrl}
                      alt={selectedProfile.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    getInitials(selectedProfile.name)
                  )}
                </div>

                <div>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#1d5bd6]">
                    Hi, {selectedProfile.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedProfile.role === 'owner'
                      ? 'Owner / Admin'
                      : selectedIsAttendanceOnly
                      ? 'Staff (Non-POS)'
                      : 'Kasir'}{' '}
                    · {state.settings.outletName}
                  </p>
                </div>

                <div className="py-2">
                  <p className="text-4xl sm:text-5xl font-extrabold font-mono-num tracking-tight text-slate-900">
                    {formattedDigitalClock}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">{formattedTodayDate}</p>
                </div>

                <p
                  className={`text-xs font-semibold font-mono-num ${
                    selectedAtt
                      ? selectedAtt.clockOutAt
                        ? 'text-slate-500'
                        : selectedAtt.isLate
                        ? 'text-red-600'
                        : 'text-emerald-600'
                      : 'text-amber-700'
                  }`}
                >
                  {selectedAtt
                    ? selectedAtt.clockOutAt
                      ? `Masuk ${formatShortTime(selectedAtt.clockInAt)} · Pulang ${formatShortTime(selectedAtt.clockOutAt)}`
                      : `Masuk ${formatShortTime(selectedAtt.clockInAt)}${
                          selectedAtt.shiftSessionName ? ` · ${selectedAtt.shiftSessionName}` : ''
                        }${
                          selectedAtt.isLate
                            ? ` (Telat ${selectedAtt.lateMinutes || 0}m)`
                            : ' (Tepat Waktu)'
                        }`
                    : 'Belum absen hari ini'}
                </p>
              </div>

              {/* Right Column: Action Card + Riwayat Absensi */}
              <div className="flex flex-col gap-4">
                <div
                  className={`rounded-3xl p-6 flex-1 min-h-[220px] flex flex-col items-center justify-center text-center gap-3 text-white shadow-lg ${
                    !selectedAtt
                      ? 'bg-gradient-to-br from-[#1d5bd6] to-[#1546ad]'
                      : !selectedAtt.clockOutAt
                      ? 'bg-amber-600'
                      : 'bg-emerald-600'
                  }`}
                >
                  {!selectedAtt ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setAttendanceTarget({ user: selectedProfile, mode: 'clock_in' })
                        }
                        className="w-28 h-28 rounded-full bg-white text-[#1d5bd6] hover:scale-105 active:scale-95 transition shadow-xl ring-8 ring-white/25 flex flex-col items-center justify-center gap-1.5"
                      >
                        <Camera className="w-7 h-7" />
                        <span className="text-xs font-extrabold">Absen Masuk</span>
                      </button>
                      <p className="text-xs text-blue-100">
                        Ketuk untuk ambil foto &amp; pilih sesi shift
                      </p>
                    </>
                  ) : !selectedAtt.clockOutAt ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setAttendanceTarget({ user: selectedProfile, mode: 'clock_out' })
                        }
                        className="w-28 h-28 rounded-full bg-white text-amber-700 hover:scale-105 active:scale-95 transition shadow-xl ring-8 ring-white/25 flex flex-col items-center justify-center gap-1.5"
                      >
                        <LogOut className="w-7 h-7" />
                        <span className="text-xs font-extrabold">Absen Pulang</span>
                      </button>
                      <p className="text-xs text-amber-100">
                        Sedang bertugas sejak {formatShortTime(selectedAtt.clockInAt)}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="w-24 h-24 rounded-full bg-white text-emerald-600 shadow-lg ring-8 ring-white/20 flex flex-col items-center justify-center gap-1">
                        <CheckCircle2 className="w-8 h-8" />
                        <span className="text-xs font-extrabold">Selesai</span>
                      </div>
                      <p className="text-xs text-emerald-100">
                        Absensi hari ini sudah tercatat lengkap
                      </p>
                    </>
                  )}
                </div>

                {/* Bottom Glass Riwayat Absensi Card */}
                <div className="rounded-3xl bg-white/70 backdrop-blur-xl border border-blue-200/60 shadow-[0_8px_24px_-10px_rgba(29,91,214,0.12)] p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Riwayat Absensi</p>
                      <p className="text-[11px] text-slate-500">{formattedTodayDate}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAttendanceModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 text-xs font-bold transition min-h-[34px]"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Riwayat Absensi</span>
                    </button>
                  </div>

                  {selectedAtt ? (
                    <div className="flex items-center gap-3 rounded-xl bg-white/80 border border-slate-200/70 p-2.5">
                      {selectedAtt.clockInPhoto && (
                        <img
                          src={selectedAtt.clockInPhoto}
                          alt={selectedProfile.name}
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="font-bold text-slate-800 truncate">
                          {selectedAtt.shiftSessionName || 'Absensi Harian'}
                        </p>
                        <p className="text-[11px] font-mono-num text-slate-500 truncate">
                          Masuk {formatShortTime(selectedAtt.clockInAt)}
                          {selectedAtt.clockOutAt
                            ? ` · Pulang ${formatShortTime(selectedAtt.clockOutAt)}`
                            : ''}
                          {selectedAtt.isLate
                            ? ` · Telat ${selectedAtt.lateMinutes || 0}m`
                            : ' · Tepat Waktu'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 text-center py-2">
                      Belum ada catatan absensi hari ini
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Attendance Quick Overview Modal */}
        {showAttendanceModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
            <div className="w-full max-w-lg rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col max-h-[85vh]">
              <div className="px-5 py-4 border-b border-blue-200/50 bg-white/45 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Absensi Kasir Hari Ini</h3>
                  <p className="text-xs text-slate-500">
                    Catat jam masuk &amp; jam pulang seluruh kasir outlet
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAttendanceModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-white/75"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto pos-scroll space-y-3">
                <input
                  type="text"
                  value={attendanceNote}
                  onChange={(e) => setAttendanceNote(e.target.value)}
                  placeholder="Catatan absensi opsional (misal: Shift pagi, tukar jadwal)..."
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                />

                <div className="divide-y divide-blue-100/70 border border-white/85 ring-1 ring-blue-200/45 bg-white/60 rounded-xl overflow-hidden">
                  {activeUsers.map((u) => {
                    const att = getUserTodayAttendance(u.id);
                    return (
                      <div
                        key={u.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 bg-white/45 hover:bg-white/70 transition"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-slate-900 truncate">{u.name}</p>
                            {(u.role === 'absensi' || u.permissions?.attendanceOnly) && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                                Hanya Absen
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 font-mono-num">
                            {att
                              ? att.clockOutAt
                                ? `Masuk ${formatShortTime(att.clockInAt)} · Pulang ${formatShortTime(att.clockOutAt)}`
                                : `Masuk ${formatShortTime(att.clockInAt)}${
                                    att.shiftSessionName ? ` · ${att.shiftSessionName}` : ''
                                  }${att.isLate ? ` (Telat ${att.lateMinutes || 0}m)` : ' (Aktif)'}`
                              : 'Belum absen masuk'}
                          </p>
                        </div>

                        <div className="shrink-0">
                          {!att ? (
                            <button
                              type="button"
                              onClick={() => setAttendanceTarget({ user: u, mode: 'clock_in' })}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold min-h-[36px]"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>Absen Masuk</span>
                            </button>
                          ) : !att.clockOutAt ? (
                            <button
                              type="button"
                              onClick={() => setAttendanceTarget({ user: u, mode: 'clock_out' })}
                              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 px-3 py-2 text-xs font-bold min-h-[36px]"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Absen Pulang</span>
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-slate-400">
                              Sudah Pulang
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Photo + Shift Session Attendance Capture Modal */}
        <AttendanceCaptureModal
          open={Boolean(attendanceTarget)}
          mode={attendanceTarget?.mode || 'clock_in'}
          user={attendanceTarget?.user || null}
          initialNotes={attendanceNote}
          onClose={() => setAttendanceTarget(null)}
          onComplete={() => setAttendanceNote('')}
        />

        {/* Add User Modal */}
        {showAddUser && (
          <AddUserModal
            form={newUserForm}
            setForm={setNewUserForm}
            onClose={() => setShowAddUser(false)}
            onSubmit={handleCreateUserSubmit}
          />
        )}
        <span className="text-xs font-semibold text-slate-400 tracking-wide">
          Version {APP_VERSION}
        </span>
      </div>
    );
  }

  // SCREEN 1: Halaman Login Awal (Cobalt Blue Gradient + Split Card + Mode Client Bar)
  return (
    <div className="relative h-dvh w-full overflow-y-auto overflow-x-hidden pos-scroll bg-gradient-to-br from-[#0d3fb0] via-[#1751cb] to-[#1d5bd6]">
      <div className="min-h-full w-full flex flex-col items-center p-4 sm:p-6 md:p-8 gap-3 sm:gap-4">
        <div className="w-full max-w-[980px] flex justify-end shrink-0">
          <WifiStatusBadge variant="dark" />
        </div>

        <div className="w-full max-w-[980px] my-auto flex flex-col items-center gap-4 pb-2">
          <div className="w-full rounded-3xl bg-white/95 border border-white/80 shadow-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
            {/* Left Cobalt Blue Panel */}
            <div className="md:col-span-5 bg-[#1652cf] text-white p-7 sm:p-10 flex flex-col justify-between relative overflow-hidden">
              {/* Subtle decorative radial circles like reference */}
              <div className="pointer-events-none absolute -top-16 -right-16 w-52 h-52 rounded-full bg-white/8" />
              <div className="pointer-events-none absolute -bottom-20 -left-16 w-60 h-60 rounded-full bg-white/8" />

              <div className="relative z-10 space-y-5">
                {(() => {
                  const isPercetakanBrand =
                    (authMode === 'register' && regForm.businessType === 'percetakan') ||
                    (authMode === 'login' && state.settings.businessType === 'percetakan');
                  return (
                    <>
                      <div className="w-13 h-13 rounded-2xl bg-white/95 text-[#1d5bd6] font-extrabold text-lg flex items-center justify-center shadow-md overflow-hidden p-1.5">
                        {isPercetakanBrand ? (
                          <PercetakanLogoMark className="w-9 h-9" />
                        ) : (
                          'EZ'
                        )}
                      </div>

                      <div>
                        <h1 className="text-3xl font-extrabold tracking-tight">
                          EZ POS
                        </h1>
                        <p className="text-sm font-semibold text-white/95 mt-2">
                          Satu Aplikasi Kasir untuk Semua Jenis Usaha
                        </p>
                        <p className="text-xs sm:text-sm text-blue-100 leading-relaxed mt-2 max-w-xs">
                          Transaksi cepat, stok selalu rapi, dan penjualan bisa dipantau real-time dari mana saja — simpel untuk tim, tenang untuk owner.
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="relative z-10 mt-10 space-y-3 text-xs sm:text-sm text-blue-50">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span>Fleksibel untuk F&amp;B, Retail, Toko Umum, Jasa &amp; Percetakan</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span>Promo Otomatis, Poin, Deposit &amp; Komisi Karyawan</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span>Struk Bluetooth Thermal, Laporan Shift &amp; Multi-Perangkat</span>
                </div>
              </div>
            </div>

            {/* Right Login / Registration Panel */}
            <div className="md:col-span-7 p-6 sm:p-10 flex flex-col justify-center bg-white">

          {authMode === 'register' ? (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div>
                <span className="inline-block rounded-md bg-blue-50/90 border border-blue-200/70 text-[#1d5bd6] px-2.5 py-0.5 text-[11px] font-bold mb-2">
                  {hasRegisteredUsers ? 'Buat Akun Usaha / Outlet Baru' : 'Setup Awal Aplikasi'}
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                  Registrasi Usaha &amp; Akun Baru
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                  Lengkapi data usaha baru Anda untuk mulai menginput produk dan bertransaksi.
                </p>
              </div>

              {regError && (
                <div className="rounded-xl bg-red-50/90 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {regError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Usaha / Toko / Outlet
                </label>
                <div className="relative">
                  <Store className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={regForm.outletName}
                    onChange={(e) => setRegForm((f) => ({ ...f, outletName: e.target.value }))}
                    placeholder="Contoh: Kopi Senja / Percetakan Karya / Toko Berkah"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Jenis Usaha
                </label>
                <select
                  value={regForm.businessType}
                  onChange={(e) =>
                    setRegForm((f) => ({ ...f, businessType: e.target.value as BusinessType }))
                  }
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                >
                  {BUSINESS_PROFILES.map((bp) => (
                    <option key={bp.id} value={bp.id}>
                      {bp.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Pemilik (Owner)
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.ownerName}
                    onChange={(e) => setRegForm((f) => ({ ...f, ownerName: e.target.value }))}
                    placeholder="Nama lengkap..."
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    No. HP / WA (Opsional)
                  </label>
                  <input
                    type="text"
                    value={regForm.phone}
                    onChange={(e) => setRegForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="0812-xxxx-xxxx"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={regForm.username}
                    onChange={(e) => setRegForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder="owner"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      value={regForm.password}
                      onChange={(e) => setRegForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder="••••••"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-3 pr-8 py-2 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                      aria-label="Lihat password"
                    >
                      {showRegPassword ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">PIN (4 Digit)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={regForm.pin}
                    onChange={(e) =>
                      setRegForm((f) => ({
                        ...f,
                        pin: e.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    placeholder="0000"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num text-center text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] active:scale-[0.99] text-white font-bold py-3 text-sm shadow-sm shadow-blue-600/20 transition min-h-[46px] flex items-center justify-center gap-2 mt-1"
              >
                <span>Daftar &amp; Mulai Gunakan POS</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="pt-2 text-center text-xs text-slate-500">
                Sudah punya akun?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setLoginError('');
                  }}
                  className="font-bold text-[#1d5bd6] hover:underline"
                >
                  Masuk di sini
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <h2 className="text-2xl font-extrabold text-slate-900">Masuk ke EZ POS</h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
                  Silakan masukkan username dan password akun kasir Anda untuk melanjutkan.
                </p>
              </div>

              {loginError && (
                <div className="rounded-xl bg-red-50/90 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {loginError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Username</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Masukkan username..."
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-4 py-3 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[46px]"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password..."
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-10 py-3 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[46px]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Lihat password"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] active:scale-[0.99] text-white font-bold py-3.5 text-sm shadow-sm shadow-blue-600/20 transition min-h-[48px] flex items-center justify-center gap-2"
              >
                <span>Masuk Sekarang</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="pt-3 mt-1 border-t border-blue-200/50 space-y-2.5 text-xs">
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowForgotPassword(true)}
                    className="font-semibold text-slate-500 hover:text-[#1d5bd6] hover:underline transition"
                  >
                    Lupa password?
                  </button>
                </div>
                <div className="text-center text-slate-500">
                  Belum punya akun?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setRegError('');
                      setLoginError('');
                    }}
                    className="font-bold text-[#1d5bd6] hover:underline"
                  >
                    Klik untuk daftar
                  </button>
                </div>
                <div className="pt-2 border-t border-blue-100/80">
                  {firebaseUser ? (
                    <div
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                        cloudSyncStatus === 'error'
                          ? 'bg-red-50/90 border-red-200'
                          : 'bg-emerald-50/90 border-emerald-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <p
                          className={`font-bold truncate ${
                            cloudSyncStatus === 'error' ? 'text-red-800' : 'text-emerald-800'
                          }`}
                        >
                          {cloudSyncStatus === 'syncing'
                            ? 'Menyinkronkan Cloud...'
                            : cloudSyncStatus === 'connecting'
                            ? 'Menghubungkan Cloud...'
                            : cloudSyncStatus === 'error'
                            ? 'Sync Cloud Bermasalah'
                            : 'Cloud Google Aktif'}
                        </p>
                        <p
                          className={`text-[10px] truncate ${
                            cloudSyncStatus === 'error' ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {cloudSyncStatus === 'error' && cloudSyncError
                            ? cloudSyncError
                            : firebaseUser.email}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {cloudSyncStatus === 'error' && (
                          <button
                            type="button"
                            onClick={() => void syncNowToCloud()}
                            className="font-bold text-[#1d5bd6] hover:underline"
                          >
                            Coba
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void signOutCloudGoogle()}
                          className="font-bold text-red-600 hover:underline"
                        >
                          Lepas
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void signInCloudGoogle()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-3 py-2.5 text-xs font-bold transition min-h-[40px]"
                    >
                      <LogIn className="w-3.5 h-3.5 text-[#1d5bd6]" />
                      <span>Sinkronkan dengan Akun Google</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}
            </div>
          </div>

          {/* Icon Mode Client & Version di Bawah Halaman Login */}
          <div className="flex flex-col items-center justify-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowClientModal(true)}
              title={
                clientServerConfig.mode === 'client'
                  ? `Mode Client (${clientServerConfig.roomCode})`
                  : 'Mode Client (Multi-Perangkat)'
              }
              aria-label="Mode Client"
              className="relative w-11 h-11 rounded-2xl bg-white/15 hover:bg-white/25 active:scale-95 border border-white/25 text-white flex items-center justify-center shadow-lg transition"
            >
              <Laptop className="w-5 h-5" />
              {clientServerConfig.mode === 'client' && (
                <span
                  className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-[#1652cf] ${
                    clientServerStatus.connectionState === 'connected'
                      ? 'bg-emerald-400'
                      : clientServerStatus.connectionState === 'error'
                      ? 'bg-red-400'
                      : 'bg-amber-400 animate-pulse'
                  }`}
                />
              )}
            </button>
            <span className="text-xs font-semibold text-white/85 tracking-wide">
              Version {APP_VERSION}
            </span>
          </div>
        </div>
      </div>

      {showAddUser && (
        <AddUserModal
          form={newUserForm}
          setForm={setNewUserForm}
          onClose={() => setShowAddUser(false)}
          onSubmit={handleCreateUserSubmit}
        />
      )}

      {showForgotPassword && (
        <ForgotPasswordModal
          initialUsername={username}
          hasUsers={hasRegisteredUsers}
          onClose={() => setShowForgotPassword(false)}
          onReset={resetUserPassword}
          onGoToRegister={() => {
            setShowForgotPassword(false);
            setAuthMode('register');
            setRegError('');
          }}
          onSuccess={(uname) => {
            setUsername(uname);
            setPassword('');
            setLoginError('');
            setShowForgotPassword(false);
            notify('Password berhasil diperbarui. Silakan login dengan password baru.', 'success');
          }}
        />
      )}

      {showClientModal && (
        <ClientPairingModal
          initialServerUrl={clientServerConfig.serverUrl || getDefaultServerOrigin()}
          initialRoomCode={clientServerConfig.roomCode}
          isClientMode={clientServerConfig.mode === 'client'}
          connectionState={clientServerStatus.connectionState}
          connectionError={clientServerStatus.error}
          onSwitchStandalone={() => {
            updateClientServerConfig({ mode: 'standalone' });
            setShowClientModal(false);
            notify('Beralih ke Mode Lokal.', 'info');
          }}
          onClose={() => setShowClientModal(false)}
          onConnect={connectAsClient}
        />
      )}
    </div>
  );
};

interface AddUserModalProps {
  form: {
    name: string;
    username: string;
    password: string;
    pin: string;
    role: UserRole;
  };
  setForm: React.Dispatch<
    React.SetStateAction<{
      name: string;
      username: string;
      password: string;
      pin: string;
      role: UserRole;
    }>
  >;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

const AddUserModal: React.FC<AddUserModalProps> = ({ form, setForm, onClose, onSubmit }) => {
  const isAttendanceOnly = form.role === 'absensi';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl bg-white border border-blue-200/70 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-blue-200/50 bg-slate-50/70 flex items-center justify-between shrink-0">
          <h3 className="text-base font-bold text-slate-900">Tambah User Baru</h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-3 overflow-y-auto pos-scroll">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Role / Akses</label>
            <select
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
              className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
            >
              <option value="kasir">Kasir (Akses POS)</option>
              <option value="absensi">Hanya Absensi (Non-POS)</option>
              <option value="owner">Owner</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isAttendanceOnly ? 'Nama Karyawan' : 'Nama Kasir / User'}
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={isAttendanceOnly ? 'Contoh: Budi (Dapur)' : 'Contoh: Kasir 2'}
              className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
            />
          </div>
          {isAttendanceOnly ? (
            <div className="rounded-xl bg-white/65 border border-blue-200/70 px-3.5 py-2.5 text-xs text-slate-600">
              User ini tidak memiliki akses login ke layar kasir POS dan hanya muncul pada daftar Absensi Foto &amp; Sesi Shift.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={form.username}
                    onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder="kasir2"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                  <input
                    type="text"
                    required
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="123"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">PIN 4 Digit</label>
                <input
                  type="text"
                  maxLength={4}
                  required
                  value={form.pin}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 4) }))
                  }
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                />
              </div>
            </>
          )}
          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-blue-200/70 bg-white/70 hover:bg-white py-2.5 text-sm font-semibold min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 text-sm font-bold shadow-sm shadow-blue-600/20 min-h-[44px]"
            >
              Simpan User
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

interface ForgotPasswordModalProps {
  initialUsername: string;
  hasUsers: boolean;
  onClose: () => void;
  onReset: (params: { username: string; pin: string; newPassword: string }) => {
    ok: boolean;
    error?: string;
  };
  onGoToRegister: () => void;
  onSuccess: (username: string) => void;
}

const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  initialUsername,
  hasUsers,
  onClose,
  onReset,
  onGoToRegister,
  onSuccess,
}) => {
  const [uname, setUname] = useState(initialUsername);
  const [pin, setPin] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [err, setErr] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (newPass !== confirmPass) {
      setErr('Konfirmasi password baru tidak sama.');
      return;
    }
    const res = onReset({ username: uname, pin, newPassword: newPass });
    if (!res.ok) {
      setErr(res.error || 'Gagal mereset password.');
      return;
    }
    onSuccess(uname.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl bg-white border border-blue-200/70 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-200/50 bg-slate-50/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50/90 border border-blue-200/70 text-[#1d5bd6] flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Lupa Password</h3>
              <p className="text-[11px] text-slate-500">
                Verifikasi dengan 4 digit PIN akun atau PIN Owner
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!hasUsers ? (
          <div className="p-5 space-y-4 overflow-y-auto pos-scroll">
            <div className="rounded-xl bg-amber-50/85 border border-amber-200 px-3.5 py-3 text-xs text-amber-800 leading-relaxed">
              Belum ada akun usaha yang terdaftar di perangkat ini. Silakan buat akun terlebih
              dahulu melalui halaman pendaftaran.
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-blue-200/70 bg-white/70 hover:bg-white py-2.5 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={onGoToRegister}
                className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 text-xs font-bold min-h-[42px]"
              >
                Daftar Sekarang
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-3 overflow-y-auto pos-scroll">
            {err && (
              <div className="rounded-xl bg-red-50/90 border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700">
                {err}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Username Akun</label>
              <input
                type="text"
                required
                value={uname}
                onChange={(e) => setUname(e.target.value)}
                placeholder="Masukkan username..."
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                PIN 4 Digit (PIN Akun / PIN Owner)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num tracking-widest focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Password Baru</label>
              <div className="relative">
                <input
                  type={showNewPass ? 'text' : 'password'}
                  required
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder="Minimal 3 karakter..."
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-3.5 pr-10 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ulangi Password Baru
              </label>
              <input
                type={showNewPass ? 'text' : 'password'}
                required
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                placeholder="Masukkan ulang password baru..."
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-blue-200/70 bg-white/70 hover:bg-white py-2.5 text-xs font-semibold text-slate-700 min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 text-xs font-bold shadow-sm shadow-blue-600/20 min-h-[44px]"
              >
                Simpan Password Baru
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

interface ClientPairingModalProps {
  initialServerUrl: string;
  initialRoomCode: string;
  isClientMode: boolean;
  connectionState: 'standalone' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  connectionError?: string | null;
  onSwitchStandalone: () => void;
  onClose: () => void;
  onConnect: (params: {
    serverUrl: string;
    roomCode?: string;
    authCode: string;
    deviceName?: string;
  }) => Promise<{ ok: boolean; message: string }>;
}

const ClientPairingModal: React.FC<ClientPairingModalProps> = ({
  initialServerUrl,
  initialRoomCode,
  isClientMode,
  connectionState,
  connectionError,
  onSwitchStandalone,
  onClose,
  onConnect,
}) => {
  const [tab, setTab] = useState<'scan' | 'code'>('scan');
  const [authCode, setAuthCode] = useState('');
  const [roomCode, setRoomCode] = useState(initialRoomCode || 'EZPOS-01');
  const [deviceName, setDeviceName] = useState('Perangkat Kasir Client');
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [showAdvancedUrl, setShowAdvancedUrl] = useState(false);
  const [pastedLink, setPastedLink] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Live Camera & Image Upload QR Scanner state
  const [scanning, setScanning] = useState(false);
  const [scanHint, setScanHint] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const attemptPair = async (params: {
    serverUrl: string;
    roomCode?: string;
    authCode: string;
    deviceName?: string;
  }) => {
    setErrorMsg('');
    setConnecting(true);
    const res = await onConnect(params);
    setConnecting(false);
    if (!res.ok) {
      setErrorMsg(res.message);
      return;
    }
    stopCamera();
    onClose();
  };

  const handleCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authCode.trim()) {
      setErrorMsg('Masukkan Kode Autentikasi dari Server terlebih dahulu.');
      return;
    }
    await attemptPair({
      serverUrl,
      roomCode: roomCode.trim() || undefined,
      authCode: authCode.trim(),
      deviceName: deviceName.trim() || 'Perangkat Kasir Client',
    });
  };

  const handleParsedQrValue = async (rawValue: string) => {
    const parsed = parseClientJoinUrl(rawValue);
    if (!parsed) {
      setErrorMsg(
        'QR / link tidak dikenali sebagai link Client EZ POS. Pastikan Anda scan QR dari Pengaturan > Client-Server.'
      );
      return false;
    }
    stopCamera();
    setServerUrl(parsed.serverUrl);
    setRoomCode(parsed.roomCode);
    setAuthCode(parsed.authCode);
    await attemptPair({
      serverUrl: parsed.serverUrl,
      roomCode: parsed.roomCode,
      authCode: parsed.authCode,
      deviceName: deviceName.trim() || parsed.deviceName || 'Perangkat Kasir Client',
    });
    return true;
  };

  const startCameraScan = async () => {
    setErrorMsg('');
    setScanHint('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        'Kamera tidak tersedia di browser ini. Anda bisa upload gambar/screenshot QR atau tempel link Client di bawah.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      streamRef.current = stream;
      setScanning(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);

      let handled = false;
      let lastScanAt = 0;

      const tick = async (ts: number) => {
        if (!streamRef.current || handled) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0 && ts - lastScanAt >= 90) {
          lastScanAt = ts;
          try {
            let canvas = canvasRef.current;
            if (!canvas) {
              canvas = document.createElement('canvas');
              canvasRef.current = canvas;
            }
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
            const w = Math.max(1, Math.round(video.videoWidth * scale));
            const h = Math.max(1, Math.round(video.videoHeight * scale));
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
              if (decoded?.data) {
                handled = true;
                const ok = await handleParsedQrValue(decoded.data);
                if (!ok) handled = false;
                return;
              }
            }
          } catch {
            // ignore frame decode error
          }
        }
        rafRef.current = requestAnimationFrame((nextTs) => void tick(nextTs));
      };
      rafRef.current = requestAnimationFrame((ts) => void tick(ts));
    } catch {
      stopCamera();
      setErrorMsg(
        'Izin kamera ditolak atau kamera tidak ditemukan. Gunakan tombol Upload Foto QR, kamera HP, atau tempel link Client.'
      );
    }
  };

  const handleQrImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca gambar'));
        reader.readAsDataURL(file);
      });
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Format gambar tidak didukung'));
        el.src = dataUrl;
      });
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setErrorMsg('Browser gagal memproses gambar QR.');
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (!decoded?.data) {
        setErrorMsg('QR Code tidak terdeteksi pada gambar tersebut. Pastikan gambar QR jelas dan tidak terpotong.');
        return;
      }
      await handleParsedQrValue(decoded.data);
    } catch {
      setErrorMsg('Gagal membaca file gambar QR.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl bg-white border border-blue-200/70 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-200/50 bg-slate-50/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50/90 border border-blue-200/70 text-[#1d5bd6] flex items-center justify-center">
              <Laptop className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Hubungkan Mode Client
              </h3>
              <p className="text-[11px] text-slate-500">
                Sinkronkan menu, meja &amp; transaksi dari Server utama
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pos-scroll">

        {/* Active Client Status Banner inside Modal */}
        {isClientMode && (
          <div className="mx-5 mt-4 rounded-xl border border-blue-200/70 bg-white/65 backdrop-blur-md px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800 truncate">
                {connectionState === 'connected'
                  ? `Terhubung ke Room ${initialRoomCode}`
                  : connectionState === 'error'
                  ? 'Mode Client Gagal Terhubung'
                  : 'Menghubungkan ke Server...'}
              </p>
              {connectionError && (
                <p className="text-[11px] text-red-600 truncate">{connectionError}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onSwitchStandalone}
              className="rounded-lg border border-blue-200/75 bg-white/80 hover:bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 shrink-0"
            >
              Mode Lokal
            </button>
          </div>
        )}

        {/* Tab Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1.5 bg-white/60 border border-blue-200/60 backdrop-blur-md p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setTab('scan');
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                tab === 'scan'
                  ? 'bg-white/95 text-[#1d5bd6] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan QR / Link</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setErrorMsg('');
                setTab('code');
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                tab === 'code'
                  ? 'bg-white/95 text-[#1d5bd6] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Masukkan Kode</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-3.5">
          {errorMsg && (
            <div className="rounded-xl bg-red-50/90 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {errorMsg}
            </div>
          )}

          {tab === 'code' ? (
            <form onSubmit={handleCodeSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Kode Autentikasi Server
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={authCode}
                    onChange={(e) => setAuthCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: 1234 atau 6 digit kode di Server"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-3.5 py-2.5 text-sm font-mono-num font-bold tracking-wider focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode Room (Opsional)
                  </label>
                  <input
                    type="text"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="EZPOS-01"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-xs font-mono-num font-bold focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Perangkat Ini
                  </label>
                  <input
                    type="text"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="Kasir 2 / HP Waiter"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                  />
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedUrl((v) => !v)}
                  className="text-[11px] font-bold text-[#1d5bd6] hover:underline"
                >
                  {showAdvancedUrl
                    ? 'Sembunyikan Alamat Server'
                    : 'Ubah Alamat URL Server (Jika beda jaringan / LAN IP)'}
                </button>
                {showAdvancedUrl && (
                  <input
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="http://192.168.1.10:3000"
                    className="mt-1.5 w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                  />
                )}
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onClose();
                  }}
                  className="flex-1 rounded-xl border border-blue-200/70 bg-white/70 hover:bg-white py-2.5 text-xs font-semibold text-slate-700 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={connecting}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 text-xs font-bold shadow-sm shadow-blue-600/20 min-h-[44px] disabled:opacity-60"
                >
                  {connecting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wifi className="w-4 h-4" />
                  )}
                  <span>{connecting ? 'Menghubungkan...' : 'Hubungkan Client'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Perangkat Client Ini
                </label>
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="HP Kasir 2 / Tablet Waiter"
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                />
              </div>

              {connecting && (
                <div className="rounded-xl bg-blue-50/90 border border-blue-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[#1d5bd6]">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Menghubungkan otomatis ke Server...</span>
                </div>
              )}

              {!scanning ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => void startCameraScan()}
                    className="w-full rounded-xl border-2 border-dashed border-blue-300/80 bg-blue-50/70 hover:bg-blue-50 backdrop-blur-sm py-4 px-4 flex flex-col items-center justify-center gap-1.5 text-[#1d5bd6] transition disabled:opacity-60"
                  >
                    <Camera className="w-7 h-7" />
                    <span className="text-xs font-extrabold">Buka Kamera untuk Scan QR Server</span>
                    <span className="text-[11px] text-slate-500 text-center">
                      Scan QR dari Pengaturan &rarr; Client-Server di Server, langsung masuk otomatis
                    </span>
                  </button>

                  <input
                    ref={qrFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleQrImageUpload(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => qrFileInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200/70 bg-white/75 hover:bg-white py-2.5 px-3 text-xs font-bold text-slate-700 transition disabled:opacity-60"
                  >
                    <Upload className="w-4 h-4 text-[#1d5bd6]" />
                    <span>Upload Gambar / Screenshot QR</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video border border-slate-300">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-36 h-36 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
                    </div>
                  </div>
                  {scanHint && (
                    <p className="text-[11px] text-amber-700 bg-amber-50/90 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {scanHint}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="w-full rounded-xl border border-blue-200/70 bg-white/75 hover:bg-white py-2 text-xs font-bold text-slate-700"
                  >
                    Tutup Kamera
                  </button>
                </div>
              )}

              <div className="pt-2 border-t border-blue-200/50 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Atau Tempel Link Client dari Server
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pastedLink}
                    onChange={(e) => setPastedLink(e.target.value)}
                    placeholder="https://.../?mode=client&room=EZPOS-01&auth=..."
                    className="flex-1 rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                  />
                  <button
                    type="button"
                    disabled={connecting || !pastedLink.trim()}
                    onClick={() => void handleParsedQrValue(pastedLink)}
                    className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50 min-h-[40px]"
                  >
                    Gabung
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};

