<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiConnect } from '@/plugins/apiConnect'
import { useAppStore } from '@/stores/app'
import { getApiErrorMessage } from '@/utils/apiError'

const route = useRoute()
const router = useRouter()
const store = useAppStore()
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''))
const loading = ref(false)
const sending = ref(false)
const confirmed = ref(false)
const message = ref('')
const errorMessage = ref('')
const email = computed(() => store.user?.email || '')

function resumeInvitation() {
  const pendingToken = sessionStorage.getItem('maptree:pending-invitation')
  if (pendingToken) {
    void router.push(`/accept-invitation?token=${encodeURIComponent(pendingToken)}`)
  }
}

async function confirmEmail() {
  if (!token.value) return
  loading.value = true
  errorMessage.value = ''
  try {
    const { data } = await apiConnect.post<{ verified: boolean; message: string }>(
      '/auth/email-verification/confirm',
      { token: token.value },
    )
    confirmed.value = data.verified
    message.value = data.message || 'E-mail confirmado com sucesso.'
    resumeInvitation()
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error, 'O link de confirmação não está mais disponível.')
  } finally {
    loading.value = false
  }
}

async function requestConfirmation() {
  if (!apiConnect.isAuthenticated()) {
    void router.push({ name: 'Login', query: { redirect: '/verify-email' } })
    return
  }

  sending.value = true
  errorMessage.value = ''
  try {
    const { data } = await apiConnect.post<{ verified: boolean; message: string }>(
      '/auth/email-verification',
    )
    confirmed.value = data.verified
    message.value = data.message
    if (data.verified) resumeInvitation()
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error, 'Não foi possível enviar o link de confirmação.')
  } finally {
    sending.value = false
  }
}

onMounted(() => {
  if (token.value) void confirmEmail()
})
</script>

<template>
  <main class="verification-page">
    <section class="verification-card" aria-labelledby="verification-title">
      <a class="verification-brand" href="/" @click.prevent="router.push('/')">
        <v-icon color="success">mdi-map-marker</v-icon> MapTree
      </a>
      <v-icon size="52" :color="confirmed ? 'success' : 'primary'">
        {{ confirmed ? 'mdi-email-check-outline' : 'mdi-email-fast-outline' }}
      </v-icon>
      <h1 id="verification-title">
        {{ token ? (confirmed ? 'E-mail confirmado' : 'Confirmando e-mail') : 'Confirme seu e-mail' }}
      </h1>
      <p v-if="email">Conta: <strong>{{ email }}</strong></p>
      <p v-if="message" role="status" aria-live="polite">{{ message }}</p>
      <p v-else-if="!token">Enviaremos um link seguro para o endereço da sua conta.</p>
      <v-alert v-if="errorMessage" type="error" variant="tonal" class="my-3" role="alert">
        {{ errorMessage }}
      </v-alert>
      <v-progress-circular v-if="loading" indeterminate color="primary" />
      <v-btn
        v-else-if="!token"
        color="primary"
        size="large"
        block
        :loading="sending"
        @click="requestConfirmation"
      >Enviar link de confirmação</v-btn>
      <v-btn
        v-else-if="errorMessage"
        variant="tonal"
        block
        :loading="sending"
        @click="requestConfirmation"
      >Solicitar outro link de confirmação</v-btn>
      <v-btn v-if="confirmed" variant="tonal" block @click="router.push('/user')">
        Ir para o painel
      </v-btn>
      <small>O link de confirmação vale por 30 minutos e pode ser usado uma vez.</small>
    </section>
  </main>
</template>

<style scoped>
.verification-page { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f0f4f1; color: #073426; }
.verification-card { width: min(480px,100%); padding: 34px; display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; border-radius: 26px; background: white; box-shadow: 0 18px 60px #0a3a2920; }
.verification-brand { width: 100%; display: flex; align-items: center; gap: 5px; margin-bottom: 22px; color: inherit; font-size: 20px; font-weight: 800; text-align: left; text-decoration: none; }
.verification-card h1 { margin: 0; font-size: 30px; }
.verification-card p { margin: 0; color: #506d60; }
.verification-card small { margin-top: 8px; color: #587367; }
@media (max-width: 480px) { .verification-card { padding: 24px; } .verification-card h1 { font-size: 25px; } }
</style>
