<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { apiConnect, type User } from '@/plugins/apiConnect'
import { useAppStore } from '@/stores/app'
import { getHomeRouteByRole } from '@/router/helpers/getHomeRoute'
import { getApiErrorMessage } from '@/utils/apiError'

const router = useRouter()
const store = useAppStore()

const loading = ref(false)
const saving = ref(false)
const snackbar = ref(false)
const snackbarText = ref('')
const snackbarColor = ref<'success' | 'error' | 'info'>('info')

const form = reactive({
  name: '',
  email: '',
  phone: '',
  cpf: '',
  password: '',
})

const persistedSummary = reactive({
  name: '',
  email: '',
  organizationName: '',
  isActive: true,
})

const currentUser = computed(() => store.user)

const initials = computed(() => {
  const name = form.name || currentUser.value?.name || 'Usuário'
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
})

const roleLabel = computed(() => {
  const role = currentUser.value?.role
  if (role === 'ADMIN') return 'Administrador'
  if (role === 'MANAGER') return 'Gestor'
  if (role === 'USER') return 'Funcionário'
  return 'Usuário'
})

function fillForm(user: User) {
  form.name = user.name || ''
  form.email = user.email || ''
  form.phone = user.phone || ''
  form.cpf = user.cpf || ''
  form.password = ''
}

function fillSummary(user: User) {
  persistedSummary.name = user.name || ''
  persistedSummary.email = user.email || ''
  persistedSummary.organizationName = user.organization?.name || ''
  persistedSummary.isActive = user.isActive !== false
}

function notify(text: string, color: 'success' | 'error' | 'info' = 'info') {
  snackbarText.value = text
  snackbarColor.value = color
  snackbar.value = true
}

async function loadProfile() {
  loading.value = true

  try {
    const { data } = await apiConnect.get<User>('/users/me/profile')
    if (data) {
      store.getUser(data)
      fillForm(data)
      fillSummary(data)
    }
  } catch (error) {
    console.error('Erro ao carregar perfil:', error)
    if (currentUser.value) {
      fillForm(currentUser.value)
      fillSummary(currentUser.value)
      notify(
        'Usando os dados salvos localmente. Não foi possível atualizar o perfil agora.',
        'info',
      )
      return
    }

    if (apiConnect.isAuthenticated()) {
      notify('Não foi possível carregar seus dados de perfil.', 'error')
    }
  } finally {
    loading.value = false
  }
}

async function saveProfile() {
  if (saving.value || loading.value) return
  const user = currentUser.value
  if (!user?.id) {
    notify('Não foi possível identificar o usuário logado.', 'error')
    return
  }

  saving.value = true

  const payload: Partial<Pick<User, 'name' | 'email' | 'phone' | 'cpf'>> & { password?: string } = {
    name: form.name.trim(),
    email: form.email.trim(),
    phone: form.phone.trim(),
    cpf: form.cpf.trim(),
  }

  if (form.password.trim()) payload.password = form.password.trim()

  try {
    const { data } = await apiConnect.patch<User | { count: number }>(`/users/${user.id}`, payload)
    if (!data || ('count' in data && data.count === 0)) {
      notify('A API não confirmou a atualização do perfil.', 'error')
      return
    }

    let updatedUser: User
    if ('count' in data) {
      // A atualização restrita à organização pode retornar apenas a contagem.
      form.password = ''
      try {
        const profile = await apiConnect.get<User>('/users/me/profile')
        if (!profile.data) throw new Error('Perfil indisponível')
        updatedUser = profile.data
      } catch {
        notify('Alterações salvas. Recarregue a página para atualizar o resumo do perfil.', 'info')
        return
      }
    } else {
      updatedUser = { ...user, ...data }
    }
    store.getUser(updatedUser)
    fillForm(updatedUser)
    fillSummary(updatedUser)
    notify('Perfil atualizado com sucesso.', 'success')
  } catch (error) {
    notify(getApiErrorMessage(error, 'Não foi possível salvar as alterações agora.'), 'error')
  } finally {
    saving.value = false
  }
}

function goHome() {
  const home = getHomeRouteByRole(router, currentUser.value?.role)
  router.push(home)
}

function cancel() {
  goHome()
}

onMounted(loadProfile)
</script>

<template>
  <main class="profile-page full-bleed-page">
    <section class="profile-hero">
      <div class="profile-identity">
        <v-avatar size="88" class="profile-avatar">
          <span>{{ initials }}</span>
        </v-avatar>

        <div>
          <p class="profile-eyebrow">Minha conta</p>
          <h1>Editar perfil</h1>
          <p class="profile-subtitle">
            Mantenha seus dados atualizados para identificação e contato dentro do MapTree.
          </p>
        </div>
      </div>

      <div class="profile-hero-actions">
        <v-btn
          class="home-button"
          variant="outlined"
          prepend-icon="mdi-arrow-left"
          aria-label="Voltar para a home"
          @click="goHome"
        >
          Voltar para a home
        </v-btn>

        <v-chip
          variant="flat"
          class="profile-role"
        >
          <v-icon start size="18">mdi-account-badge</v-icon>
          {{ roleLabel }}
        </v-chip>
      </div>
    </section>

    <section class="profile-content">
      <v-card class="profile-card account-card" flat>
        <div class="section-title">
          <v-icon color="green-darken-2">mdi-account-circle</v-icon>
          <span>Resumo</span>
        </div>

        <div class="account-summary">
          <div class="summary-item">
            <span>Nome</span>
            <strong>{{ persistedSummary.name || 'Não informado' }}</strong>
          </div>
          <div class="summary-item">
            <span>Email</span>
            <strong>{{ persistedSummary.email || 'Não informado' }}</strong>
          </div>
          <div class="summary-item">
            <span>Organização</span>
            <strong>{{ persistedSummary.organizationName || 'Não vinculada' }}</strong>
          </div>
          <div class="summary-item">
            <span>Status</span>
            <strong>{{ persistedSummary.isActive ? 'Ativo' : 'Inativo' }}</strong>
          </div>
        </div>
      </v-card>

      <v-card class="profile-card form-card" flat>
        <div class="section-title">
          <v-icon color="green-darken-2">mdi-pencil</v-icon>
          <span>Dados pessoais</span>
        </div>

        <v-progress-linear v-if="loading" indeterminate color="green-darken-2" class="mb-5" />

        <v-form @submit.prevent="saveProfile">
          <div class="form-grid">
            <v-text-field
              v-model="form.name"
              label="Nome completo"
              prepend-inner-icon="mdi-account"
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              :disabled="loading || saving"
            />

            <v-text-field
              v-model="form.email"
              label="Email"
              prepend-inner-icon="mdi-email"
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              :disabled="loading || saving"
            />

            <v-text-field
              v-model="form.phone"
              label="Telefone"
              prepend-inner-icon="mdi-phone"
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              :disabled="loading || saving"
            />

            <v-text-field
              v-model="form.cpf"
              label="CPF"
              prepend-inner-icon="mdi-card-account-details"
              variant="outlined"
              density="comfortable"
              hide-details="auto"
              :disabled="loading || saving"
            />
          </div>

          <v-divider class="my-6" />

          <v-text-field
            v-model="form.password"
            label="Nova senha"
            placeholder="Preencha apenas se quiser alterar"
            prepend-inner-icon="mdi-lock"
            variant="outlined"
            density="comfortable"
            type="password"
            hide-details="auto"
            :disabled="loading || saving"
          />

          <div class="profile-actions">
            <v-btn variant="text" color="grey-darken-2" :disabled="saving" @click="cancel">
              Cancelar
            </v-btn>
            <v-btn
              color="#C1E328"
              variant="flat"
              :loading="saving"
              :disabled="loading"
              type="submit"
            >
              Salvar alterações
            </v-btn>
          </div>
        </v-form>
      </v-card>
    </section>

    <v-snackbar v-model="snackbar" :color="snackbarColor" location="bottom right" timeout="3500">
      {{ snackbarText }}
    </v-snackbar>
  </main>
</template>

<style scoped>
.profile-page {
  min-height: calc(100dvh - 64px);
  background: var(--mt-canvas);
  color: var(--mt-ink);
}

.profile-hero {
  width: 100%;
  min-height: 240px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: clamp(24px, 5vw, 56px);
  background:
    linear-gradient(135deg, rgba(20, 67, 53, 0.96), rgba(38, 126, 83, 0.92)),
    url('@/assets/Logomaptreeverde.png') right 8% center / min(320px, 55vw) no-repeat;
  color: #ffffff;
}

.profile-identity {
  display: flex;
  align-items: center;
  gap: 24px;
  min-width: 0;
  flex: 1 1 auto;
  max-width: 820px;
}

.profile-identity > div:last-child {
  min-width: 0;
}

.profile-avatar {
  flex: 0 0 auto;
  background: #c1e328;
  color: #163829;
  font-size: 2rem;
  font-weight: 900;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.2);
}

.profile-avatar span {
  font-weight: 900;
}

.profile-eyebrow {
  margin: 0 0 8px;
  color: #d6f36d;
  font-size: 0.82rem;
  font-weight: 800;
  text-transform: uppercase;
}

.profile-hero h1 {
  margin: 0;
  font-size: clamp(2rem, 4vw, 4rem);
  line-height: 1;
  font-weight: 900;
}

.profile-subtitle {
  max-width: 620px;
  margin: 14px 0 0;
  color: rgba(255, 255, 255, 0.82);
  font-size: 1rem;
}

.profile-hero-actions {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: flex-end;
  gap: 12px;
}

.home-button {
  min-height: 44px;
  padding-inline: 18px;
  border: 1px solid rgba(255, 255, 255, 0.7);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff !important;
  font-weight: 800;
  letter-spacing: 0.01em;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    transform 0.2s ease;
}

.home-button:hover {
  border-color: #d6f36d;
  background: rgba(214, 243, 109, 0.2);
  transform: translateY(-1px);
}

.home-button:focus-visible {
  outline: 3px solid #d6f36d;
  outline-offset: 3px;
}

.profile-role {
  flex: 0 0 auto;
  background-color: var(--mt-surface-soft);
  color: var(--mt-ink);
  font-weight: 800;
}

.profile-role :deep(.v-icon) {
  color: inherit;
}

.profile-content {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: 24px;
  width: 100%;
  padding: clamp(16px, 4vw, 40px);
}

.profile-card {
  border: 1px solid var(--mt-border);
  border-radius: 8px;
  background: var(--mt-surface);
  padding: clamp(18px, 3vw, 28px);
}

.section-title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 20px;
  color: var(--mt-ink);
  font-size: 1rem;
  font-weight: 900;
}

.section-title span {
  font-weight: 900;
}

.account-summary {
  display: grid;
  gap: 12px;
}

.summary-item {
  display: grid;
  gap: 4px;
  padding: 14px;
  border-radius: 8px;
  background: var(--mt-surface-soft);
}

.summary-item span {
  color: var(--mt-text-muted);
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
}

.summary-item strong {
  color: var(--mt-ink);
  font-weight: 800;
  overflow-wrap: anywhere;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.profile-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 24px;
}

@media (max-width: 900px) {
  .profile-hero {
    align-items: flex-start;
    flex-direction: column;
    min-height: auto;
  }

  .profile-hero-actions {
    align-items: center;
    flex-direction: row;
    justify-content: space-between;
    width: 100%;
  }

  .profile-content {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 620px) {
  .profile-identity {
    align-items: flex-start;
    flex-direction: column;
    gap: 16px;
  }

  .profile-avatar {
    width: 72px !important;
    height: 72px !important;
    font-size: 1.5rem;
  }

  .profile-hero-actions {
    align-items: stretch;
    flex-direction: column;
    width: 100%;
  }

  .home-button {
    width: 100%;
  }

  .profile-role {
    align-self: flex-start;
  }

  .form-grid {
    grid-template-columns: 1fr;
  }

  .profile-actions {
    flex-direction: column-reverse;
  }

  .profile-actions .v-btn {
    width: 100%;
  }
}
</style>
