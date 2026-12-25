import React, { useState } from 'react';
import { Cloud, Lock, Mail, User as UserIcon, ShieldCheck, HardDrive, Images } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, Input } from '@/components/ui/primitives';

export function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
    } catch (err) {
      setError((err as Error).message || 'No se pudo completar la operación.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Left Hero */}
      <div className="hidden flex-col justify-between bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-500 shadow-lg">
            <Cloud className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">TeleCloud</h1>
            <p className="text-xs text-sky-300">Personal Cloud Storage</p>
          </div>
        </div>

        <div className="max-w-lg space-y-6">
          <h2 className="text-4xl font-bold leading-tight tracking-tight">
            Tu nube personal, organizada como Drive y Fotos, respaldada por Telegram MTProto.
          </h2>
          <p className="text-base leading-relaxed text-slate-300">
            Administra documentos, fotografías originales sin compresión, álbumes virtuales y videos con
            streaming parcial desde una interfaz moderna y privada.
          </p>

          <div className="grid gap-4 pt-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <HardDrive className="mb-2 h-5 w-5 text-sky-400" />
              <p className="text-sm font-semibold">Carpetas virtuales</p>
              <p className="mt-1 text-xs text-slate-400">Organización instantánea y deduplicación SHA-256.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <Images className="mb-2 h-5 w-5 text-indigo-400" />
              <p className="text-sm font-semibold">Calidad original</p>
              <p className="mt-1 text-xs text-slate-400">Metadatos EXIF, miniaturas rápidas y álbumes.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <ShieldCheck className="mb-2 h-5 w-5 text-emerald-400" />
              <p className="text-sm font-semibold">Seguridad real</p>
              <p className="mt-1 text-xs text-slate-400">Sesiones cifradas AES-256-GCM y cookies HttpOnly.</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          TeleCloud · Arquitectura modular preparada para despliegue local y VPS.
        </p>
      </div>

      {/* Right Form */}
      <div className="flex items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md p-8 shadow-xl">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold">TeleCloud</h1>
              <p className="text-xs text-muted-foreground">Almacenamiento personal en la nube</p>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-foreground">
            {mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta local'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === 'login'
              ? 'Accede a tu espacio personal de archivos y galería multimedia.'
              : 'Registra tu usuario propietario para comenzar a usar TeleCloud.'}
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-foreground">Nombre completo</label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Tu nombre"
                    className="h-10 pl-9"
                    required
                    minLength={2}
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground">Correo electrónico</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@ejemplo.com"
                  className="h-10 pl-9"
                  required
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-foreground">Contraseña</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="h-10 pl-9"
                  required
                  minLength={8}
                />
              </div>
            </div>

            <Button type="submit" className="h-10 w-full" disabled={submitting}>
              {submitting
                ? 'Procesando...'
                : mode === 'login'
                ? 'Entrar a TeleCloud'
                : 'Crear cuenta'}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === 'login' ? (
              <>
                ¿Primera vez aquí?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('register');
                  }}
                  className="font-semibold text-primary hover:underline"
                >
                  Crear una cuenta
                </button>
              </>
            ) : (
              <>
                ¿Ya tienes cuenta?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('login');
                  }}
                  className="font-semibold text-primary hover:underline"
                >
                  Iniciar sesión
                </button>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
