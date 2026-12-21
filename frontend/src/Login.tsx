import { useState, type FormEvent } from 'react'
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react'
import { ConfirmDialog } from './ConfirmDialog'
import lightLogo from './assets/yosce-light.webp'
import { Alert, AlertDescription } from './components/ui/alert'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { Checkbox } from './components/ui/checkbox'
import { Input } from './components/ui/input'
import { Label } from './components/ui/label'

export function Login({ pending, error, onLogin }: {
  pending: boolean
  error: string
  onLogin: (email: string, password: string, keepSignedIn: boolean) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [keepSignedIn, setKeepSignedIn] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [showHelp, setShowHelp] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setShowPassword(false)
    void onLogin(email, password, keepSignedIn)
  }

  return (
    <main className="login-page flex min-h-dvh flex-col items-center gap-6 px-4 py-8 sm:gap-7 sm:px-6 sm:py-10">
      <div className="space-y-2.5 text-center">
        <img src={lightLogo} width={340} height={106} alt="yosce" className="mx-auto h-auto w-32" />
        <p className="text-sm text-muted-foreground">Avaliação prática estruturada</p>
      </div>

      <Card className="w-full max-w-[27.5rem] rounded-xl p-5 shadow-sm sm:p-7">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight">Acesse sua conta</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          Entre com o e-mail cadastrado pela coordenação do curso.
        </p>

        {error && (
          <Alert variant="destructive" role="alert" className="mt-4">
            <AlertCircle /><AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={submit} className="mt-6 space-y-5" aria-busy={pending}>
          <div className="space-y-2">
            <Label htmlFor="login-email">E-mail institucional</Label>
            <Input
              id="login-email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
              required maxLength={320} value={email} disabled={pending}
              className="h-12 bg-background sm:text-base"
              onChange={event => setEmail(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <Label htmlFor="login-password">Senha</Label>
              <button
                type="button" aria-haspopup="dialog" onClick={() => setShowHelp(true)}
                className="inline-flex min-h-10 items-center rounded-sm px-1 text-sm font-medium text-primary hover:underline underline-offset-4 [@media(pointer:coarse)]:min-h-11"
              >
                Esqueci minha senha
              </button>
            </div>
            <div className="relative">
              <Input
                id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                required maxLength={256} value={password} disabled={pending}
                className="h-12 bg-background pr-24 sm:text-base"
                onChange={event => setPassword(event.target.value)}
              />
              <button
                type="button" onClick={() => setShowPassword(value => !value)} disabled={pending}
                aria-controls="login-password" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute inset-y-0 right-1.5 flex items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:text-primary focus-visible:-outline-offset-2"
              >
                {showPassword ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
                {showPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-muted-foreground">
            <Checkbox
              checked={keepSignedIn}
              disabled={pending}
              onChange={event => setKeepSignedIn(event.target.checked)}
            />
            Manter conectado neste aparelho durante a prova
          </label>

          <Button type="submit" className="h-13 w-full" disabled={pending}>
            {pending ? <>Aguarde… <Loader2 className="animate-spin" /></> : <>Entrar <ArrowRight /></>}
          </Button>
        </form>
      </Card>

      <p className="max-w-[26rem] px-2 text-center text-sm leading-relaxed text-muted-foreground">
        Dificuldade para entrar no dia da prova? Procure a coordenação da sua estação ou o suporte local.
      </p>

      {showHelp && (
        <ConfirmDialog title="Esqueci minha senha" onClose={() => setShowHelp(false)}
          actions={<Button autoFocus onClick={() => setShowHelp(false)}>Voltar ao login</Button>}
        >
          <p className="text-sm text-muted-foreground">
            Procure a coordenação do curso ou o suporte local para recuperar o acesso à sua conta.
          </p>
        </ConfirmDialog>
      )}
    </main>
  )
}
