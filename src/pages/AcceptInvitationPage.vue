<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiConnect } from '@/plugins/apiConnect'
import { useAppStore } from '@/stores/app'
import { getApiErrorMessage } from '@/utils/apiError'

interface InvitationPreview {
  email: string
  companyName: string
  expiresAt: string
}

const route = useRoute()
const router = useRouter()
const store = useAppStore()
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''))
const preview = ref<InvitationPreview | null>(null)
const loading = ref(true)
const accepting = ref(false)
const registering = ref(false)
const showRegistration = ref(false)
const registrationComplete = ref(false)
const registration = reactive({ name: '', cpf: '', phone: '', password: '' })
const errorMessage = ref('')
const successMessage = ref('')
const authenticated = computed(() => apiConnect.isAuthenticated())

async function loadInvitation() {
  loading.value = true
  errorMessage.value = ''
  try {
    if (!token.value) throw new Error('O link não contém um convite.')
    sessionStorage.setItem('maptree:pending-invitation', token.value)
    const { data } = await apiConnect.get<InvitationPreview>(
      '/organizations/invitations/preview',
      { params: { token: token.value } },
    )
    preview.value = data
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error, 'Este convite não está disponível.')
  } finally {
    loading.value = false
  }
}

function signIn() {
  if (!token.value) return
  sessionStorage.setItem('maptree:pending-invitation', token.value)
  void router.push({
    name: 'Login',
    query: { redirect: `/accept-invitation?token=${encodeURIComponent(token.value)}` },
  })
}

async function createAccount() {
  if (!token.value || registering.value) return
  if (!registration.name.trim() || !registration.cpf.trim() || !registration.phone.trim()) {
    errorMessage.value = 'Preencha nome, CPF e telefone para criar sua conta.'
    return
  }
  if (registration.password.length < 8 || registration.password.length > 72) {
    errorMessage.value = 'A senha deve ter entre 8 e 72 caracteres.'
    return
  }

  registering.value = true
  errorMessage.value = ''
  sessionStorage.setItem('maptree:pending-invitation', token.value)
  try {
    await apiConnect.post('/organizations/invitations/register', {
      token: token.value,
      name: registration.name.trim(),
      cpf: registration.cpf.replace(/\D/g, ''),
      phone: registration.phone.replace(/\D/g, ''),
      password: registration.password,
    })
    registrationComplete.value = true
    successMessage.value =
      'Conta criada. Entre com este e-mail e solicite a confirmação de endereço. Depois, volte ao convite para aceitá-lo.'
  } catch (error) {
    errorMessage.value = getApiErrorMessage(
      error,
      'Não foi possível criar a conta. Confira os dados ou entre com uma conta existente.',
    )
  } finally {
    registering.value = false
  }
}

async function acceptInvitation() {
  if (!authenticated.value || !token.value || accepting.value) return
  accepting.value = true
  errorMessage.value = ''
  try {
    const { data } = await apiConnect.post<{
      accepted: boolean
      organization: { id: string; name: string }
    }>('/organizations/invitations/accept', { token: token.value })
    successMessage.value = `Convite aceito. Você agora está vinculado a ${data.organization.name}.`
    if (store.user) {
      store.setUser({
        ...store.user,
        organization: data.organization,
        organizationId: data.organization.id,
      })
    }
    sessionStorage.removeItem('maptree:pending-invitation')
    await router.push('/user')
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error, 'Não foi possível aceitar este convite.')
  } finally {
    accepting.value = false
  }
}

function verifyEmail() {
  if (token.value) sessionStorage.setItem('maptree:pending-invitation', token.value)
  void router.push('/verify-email')
}

onMounted(loadInvitation)
</script>

<template>
  <main class="invitation-page">
    <section class="invitation-panel" aria-labelledby="invitation-title">
      <a class="invitation-brand" href="/" @click.prevent="router.push('/')">
        <v-icon color="success">mdi-map-marker</v-icon> MapTree
      </a>

      <div v-if="loading" class="invitation-state" role="status" aria-live="polite">
        <v-progress-circular indeterminate color="primary" />
        <p>Validando convite…</p>
      </div>

      <template v-else-if="preview">
        <span class="invitation-eyebrow">CONVITE PARA A EQUIPE</span>
        <h1 id="invitation-title">Entre para {{ preview.companyName }}</h1>
        <p>Este convite foi enviado para <strong>{{ preview.email }}</strong>.</p>
        <div class="company-preview">
          <v-icon color="primary">mdi-domain</v-icon>
          <div><strong>{{ preview.companyName }}</strong><span>{{ preview.email }}</span></div>
        </div>

        <v-alert v-if="errorMessage" type="error" variant="tonal" class="my-4" role="alert">
          {{ errorMessage }}
        </v-alert>
        <v-alert v-if="successMessage" type="success" variant="tonal" class="my-4" role="status">
          {{ successMessage }}
        </v-alert>

        <div class="invitation-actions">
          <v-btn v-if="!authenticated" color="primary" block size="large" @click="signIn">
            {{ registrationComplete ? 'Entrar e continuar' : 'Entrar' }}
          </v-btn>
          <v-btn
            v-if="!authenticated && !registrationComplete"
            variant="tonal"
            block
            size="large"
            @click="showRegistration = !showRegistration"
          >
            {{ showRegistration ? 'Voltar' : 'Criar conta' }}
          </v-btn>
          <v-btn
            v-if="authenticated"
            color="primary"
            block
            size="large"
            :loading="accepting"
            @click="acceptInvitation"
          >Aceitar convite</v-btn>
          <v-btn v-if="authenticated" variant="text" block @click="verifyEmail">
            Confirmar meu e-mail
          </v-btn>
        </div>

        <form
          v-if="!authenticated && showRegistration && !registrationComplete"
          class="registration-form"
          @submit.prevent="createAccount"
        >
          <v-text-field v-model="registration.name" label="Nome completo" autocomplete="name" required />
          <v-text-field v-model="registration.cpf" label="CPF" autocomplete="off" inputmode="numeric" required />
          <v-text-field v-model="registration.phone" label="Telefone" autocomplete="tel" inputmode="tel" required />
          <v-text-field
            v-model="registration.password"
            label="Senha"
            type="password"
            autocomplete="new-password"
            minlength="8"
            maxlength="72"
            required
          />
          <v-btn type="submit" color="primary" block :loading="registering">Criar conta</v-btn>
        </form>

        <small>O convite expira em {{ new Date(preview.expiresAt).toLocaleDateString('pt-BR') }}.</small>
      </template>

      <div v-else class="invitation-state">
        <v-icon size="44" color="error">mdi-link-variant-off</v-icon>
        <h1 id="invitation-title">Convite indisponível</h1>
        <p role="alert">{{ errorMessage }}</p>
        <v-btn variant="tonal" @click="loadInvitation">Tentar novamente</v-btn>
      </div>
    </section>
  </main>
</template>

<style scoped>
.invitation-page { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f0f4f1; color: #073426; }
.invitation-panel { width: min(520px, 100%); padding: 34px; border-radius: 26px; background: white; box-shadow: 0 18px 60px #0a3a2920; }
.invitation-brand { display: flex; align-items: center; gap: 5px; margin-bottom: 40px; color: inherit; font-size: 20px; font-weight: 800; text-decoration: none; }
.invitation-eyebrow { color: #537365; font-size: 11px; letter-spacing: .08em; font-weight: 800; }
.invitation-panel h1 { margin: 10px 0; font-size: 30px; line-height: 1.15; }
.invitation-panel p { color: #506d60; line-height: 1.6; }
.company-preview { display: flex; align-items: center; gap: 14px; padding: 16px; border-radius: 16px; background: #edf5ef; }
.company-preview div { display: grid; gap: 3px; }
.company-preview span, .invitation-panel small { color: #587367; }
.invitation-actions { display: grid; gap: 8px; margin: 22px 0 16px; }
.registration-form { display: grid; gap: 8px; margin: 20px 0; }
.invitation-state { min-height: 230px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; text-align: center; }
@media (max-width: 480px) { .invitation-panel { padding: 24px; } .invitation-panel h1 { font-size: 26px; } }
</style>
