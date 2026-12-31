<template>
  <v-container fluid class="page-shell">
    <!-- Cabeçalho -->
    <PageHeader
      title="Notificações"
      subtitle="Gerencie as notificações do sistema"
      :breadcrumbs="[
        { text: 'Meu Painel', to: '/manager', icon: 'mdi-view-dashboard' },
        { text: '#Notificações', icon: 'mdi-bell' },
      ]"
    />

    <!-- Resumo rápido -->
    <div class="notif-summary mb-5">
      <div class="notif-summary-item">
        <span class="notif-summary-value">{{ notificacoes.length }}</span>
        <span class="notif-summary-label">Total</span>
      </div>
      <div class="notif-summary-item notif-summary-item--danger">
        <span class="notif-summary-value">{{ countByPriority('ALTA') }}</span>
        <span class="notif-summary-label">Urgentes</span>
      </div>
      <div class="notif-summary-item notif-summary-item--warn">
        <span class="notif-summary-value">{{ countByType('SCHEDULE') }}</span>
        <span class="notif-summary-label">Agendamentos</span>
      </div>
      <div class="notif-summary-item notif-summary-item--ok">
        <span class="notif-summary-value">{{ countByType('PRUNING') }}</span>
        <span class="notif-summary-label">Relatórios</span>
      </div>
    </div>

    <!-- Abas -->
    <v-tabs v-model="tab" density="comfortable" class="mb-4 tabs-container" show-arrows>
      <v-tab value="todas">Todas</v-tab>
      <v-tab value="urgentes">Urgentes</v-tab>
      <v-tab value="agendamentos">Agendamentos</v-tab>
      <v-tab value="concluidas">Concluídas</v-tab>
      <v-tab value="relatorios">Relatórios</v-tab>
      <v-tab value="sistema">Sistema</v-tab>
      <v-tab value="ocultas">Ocultas {{ hiddenNotifications.length ? `(${hiddenNotifications.length})` : '' }}</v-tab>
    </v-tabs>

    <v-alert v-if="errorMessage" type="error" variant="tonal" class="mb-4" role="alert">
      {{ errorMessage }}
      <template #append>
        <v-btn variant="text" size="small" :loading="loading" @click="fetchAllData">Tentar novamente</v-btn>
      </template>
    </v-alert>

    <!-- Lista de Notificações -->
    <div>
      <div v-if="loading" class="text-center py-12">
        <v-progress-circular indeterminate color="primary" />
        <p class="text-caption text-grey mt-2">Sincronizando alertas...</p>
      </div>

      <v-row v-else class="mt-3">
        <v-col v-for="notificacao in filteredNotifications" :key="notificacao.id" cols="12">
          <v-card
            flat
            class="notification-card pa-5 mb-4 rounded-xl"
            :class="{ 'notification-card-clickable': notificacao.link }"
            :style="{ borderLeft: `4px solid ${prioColor(notificacao.prioridade)}` }"
            @click="goToNotificationLink(notificacao.link)"
          >
            <div class="notification-card__content d-flex justify-space-between align-start mb-2">
              <div class="notification-card__main d-flex align-start">
                <v-avatar :style="{ backgroundColor: iconBackgroundColor(notificacao.iconColor) }" size="48" class="mr-4">
                  <v-icon :color="notificacao.iconColor" size="24">
                    {{ notificacao.icon }}
                  </v-icon>
                </v-avatar>
                <div class="notification-card__copy">
                  <div class="notification-heading mb-1">
                    <p class="notification-title text-subtitle-1 font-weight-bold mb-0">{{ notificacao.titulo }}</p>
                    <v-chip v-if="notificacao.isNew" class="notification-new-badge" color="primary" size="x-small" variant="flat"
                      >NOVO</v-chip
                    >
                  </div>
                  <p class="text-body-2 text-grey-darken-1 mb-1">{{ notificacao.descricao }}</p>
                  <div class="d-flex align-center text-caption text-grey">
                    <v-icon size="12" class="mr-1">mdi-clock-outline</v-icon>
                    {{ notificacao.tempo }}
                  </div>
                </div>
              </div>

              <div class="d-flex flex-column align-end">
                <v-chip
                  :color="notificacao.prioridadeCor"
                  size="x-small"
                  variant="flat"
                  data-testid="notification-priority"
                  class="mb-2 font-weight-bold"
                >
                  {{ notificacao.prioridade }}
                </v-chip>
              </div>
            </div>

            <v-divider class="my-4" opacity="0.1" />

            <div class="d-flex justify-end gap-2">
              <v-btn
                variant="tonal"
                size="small"
                rounded="lg"
                color="grey"
                v-if="tab !== 'ocultas'"
                :disabled="pendingNotificationActions.includes(notificacao.id)"
                @click.stop="markAsRead(notificacao.id)"
              >
                {{ pendingNotificationActions.includes(notificacao.id) ? 'Salvando…' : 'Ocultar' }}
              </v-btn>
              <v-btn
                v-else
                variant="tonal"
                size="small"
                rounded="lg"
                color="primary"
                :disabled="pendingNotificationActions.includes(notificacao.id)"
                @click.stop="restoreNotification(notificacao.id)"
              >
                {{ pendingNotificationActions.includes(notificacao.id) ? 'Restaurando…' : 'Restaurar' }}
              </v-btn>
              <v-btn
                v-if="notificacao.link"
                :color="notificacao.botaoCor || 'primary'"
                variant="flat"
                size="small"
                rounded="lg"
                @click.stop="goToNotificationLink(notificacao.link)"
              >
                <v-icon start size="16">{{ getRouteIcon(notificacao.link) }}</v-icon>
                Ver Mais
              </v-btn>
            </div>
          </v-card>
        </v-col>

        <v-col v-if="filteredNotifications.length === 0" cols="12" class="text-center py-12">
          <v-icon size="64" color="grey-lighten-2">mdi-bell-off-outline</v-icon>
          <p class="text-grey mt-2">Nenhuma notificação nesta categoria.</p>
        </v-col>
      </v-row>
    </div>
  </v-container>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import type { TreeNotification } from '@/types/treeApi'
import PageHeader from '@/components/shared/PageHeader.vue'

interface ManagerNotificationsResponse {
  visible: Array<TreeNotification & { id: string }>
  hidden: Array<TreeNotification & { id: string }>
}

interface NotificationContext {
  token: string | null
  version: number
}

type NotificationReadResult = 'applied' | 'discarded' | 'failed'

export default defineComponent({
  name: 'ManagerNotificacoesView',
  components: { PageHeader },

  data: () => ({
    tab: 'todas',
    loading: false,
    errorMessage: '',
    notificacoes: [] as (TreeNotification & { id: string })[],
    hiddenNotifications: [] as (TreeNotification & { id: string })[],
    pendingNotificationActions: [] as string[],
    notificationSessionToken: null as string | null,
    notificationContextVersion: 0,
    notificationReadVersion: 0,
    notificationsAccessRevoked: false,
    notificationsDisposed: false,
  }),

  computed: {
    filteredNotifications() {
      return this.getNotificationsByTab(this.tab)
    },
  },

  mounted() {
    this.fetchAllData()
  },

  beforeUnmount() {
    this.notificationsDisposed = true
    this.notificationContextVersion += 1
    this.notificationReadVersion += 1
  },

  methods: {
    getSessionToken(): string | null {
      return typeof window === 'undefined' ? null : window.localStorage.getItem('accessToken')
    },

    resetNotificationContext(token: string | null) {
      this.notificationContextVersion += 1
      this.notificationReadVersion += 1
      this.notificationSessionToken = token
      this.notificationsAccessRevoked = false
      this.pendingNotificationActions = []
      this.loading = false
      this.errorMessage = ''
      this.clearNotifications()
    },

    getNotificationContext(): NotificationContext {
      const token = this.getSessionToken()
      if (token !== this.notificationSessionToken) this.resetNotificationContext(token)
      return { token, version: this.notificationContextVersion }
    },

    isCurrentNotificationContext(context: NotificationContext): boolean {
      if (this.notificationsDisposed || context.version !== this.notificationContextVersion) return false
      if (context.token !== this.getSessionToken()) {
        this.resetNotificationContext(this.getSessionToken())
        this.errorMessage = 'A sessão ou empresa mudou. Atualize a página para consultar os avisos atuais.'
        return false
      }
      return true
    },

    revokeNotificationContext(context: NotificationContext) {
      if (!this.isCurrentNotificationContext(context)) return
      this.resetNotificationContext(context.token)
      this.notificationsAccessRevoked = true
      this.errorMessage = 'Seu acesso às notificações mudou. Atualize a página para consultar os avisos atuais.'
    },

    clearNotifications() {
      this.notificacoes = []
      this.hiddenNotifications = []
    },

    getApiErrorStatus(error: unknown): number | undefined {
      if (!error || typeof error !== 'object') return undefined
      const status = (error as { response?: { status?: unknown } }).response?.status
      return typeof status === 'number' ? status : undefined
    },

    applyNotificationResponse(data: ManagerNotificationsResponse) {
      this.notificacoes = Array.isArray(data.visible) ? data.visible : []
      this.hiddenNotifications = Array.isArray(data.hidden) ? data.hidden : []
    },

    async readNotifications(
      context: NotificationContext,
      failureMessage: string,
    ): Promise<NotificationReadResult> {
      if (!this.isCurrentNotificationContext(context)) return 'discarded'
      const requestVersion = ++this.notificationReadVersion
      try {
        const { data } = await this.$api.get<ManagerNotificationsResponse>('/manager/notifications')
        if (!this.isCurrentNotificationContext(context) || requestVersion !== this.notificationReadVersion) {
          return 'discarded'
        }
        this.applyNotificationResponse(data)
        this.errorMessage = ''
        return 'applied'
      } catch (error) {
        if (!this.isCurrentNotificationContext(context)) return 'discarded'
        const status = this.getApiErrorStatus(error)
        // A revogação vale para todo o contexto, inclusive se outro GET já começou.
        if (status === 401 || status === 403) {
          this.revokeNotificationContext(context)
          return 'discarded'
        }
        if (requestVersion !== this.notificationReadVersion) return 'discarded'
        this.errorMessage = failureMessage
        return 'failed'
      }
    },

    async refreshAfterPreferenceChange(context: NotificationContext, patchWasAccepted = true): Promise<void> {
      const failureMessage = patchWasAccepted
        ? 'A alteração foi salva, mas não foi possível atualizar as notificações. Tente recarregar.'
        : 'A notificação não está mais disponível e a lista não pôde ser atualizada. Tente recarregar.'
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const result = await this.readNotifications(context, attempt === 1 ? failureMessage : '')
        if (result !== 'failed') return
      }
    },

    prioColor(prioridade: string): string {
      const map: Record<string, string> = {
        ALTA: 'rgb(var(--v-theme-error))',
        MEDIA: 'rgb(var(--v-theme-warning))',
        BAIXA: 'rgb(var(--v-theme-success))',
      }
      return map[prioridade] || '#cfcfcf'
    },

    iconBackgroundColor(color: string): string {
      const allowed = ['error', 'warning', 'success', 'primary', 'info']
      const themeColor = allowed.includes(color) ? color : 'primary'
      return `color-mix(in srgb, rgb(var(--v-theme-${themeColor})) 14%, var(--mt-surface))`
    },

    countByPriority(p: string): number {
      return this.notificacoes.filter((n) => n.prioridade === p).length
    },

    countByType(t: string): number {
      return this.notificacoes.filter((n) => n.type === t).length
    },

    getNotificationsByTab(tab: string) {
      if (tab === 'todas') return this.notificacoes
      if (tab === 'urgentes') return this.notificacoes.filter((n) => n.prioridade === 'ALTA')
      if (tab === 'agendamentos') return this.notificacoes.filter((n) => n.type === 'SCHEDULE')
      if (tab === 'concluidas')
        return this.notificacoes.filter((n) => n.status === 'DONE' || n.status === 'COMPLETED')
      if (tab === 'relatorios') return this.notificacoes.filter((n) => n.type === 'PRUNING')
      if (tab === 'sistema') return this.notificacoes.filter((n) => n.type === 'SYSTEM')
      if (tab === 'ocultas') return this.hiddenNotifications
      return this.notificacoes
    },

    getRouteIcon(link = '') {
      const icons: Record<string, string> = {
        '/manager': 'mdi-view-dashboard',
        '/manager/employees': 'mdi-account-group',
        '/manager/register-employee': 'mdi-account-plus',
        '/manager/reports': 'mdi-file-chart',
        '/manager/notifications': 'mdi-bell',
        '/manager/map': 'mdi-map',
      }

      return icons[link] || 'mdi-arrow-right'
    },

    goToNotificationLink(link?: string) {
      if (link) this.$router.push(link)
    },

    async fetchAllData() {
      if (this.notificationsDisposed) return
      if (this.notificationsAccessRevoked) this.resetNotificationContext(this.getSessionToken())
      const context = this.getNotificationContext()
      if (this.loading) return
      this.loading = true
      this.errorMessage = ''
      try {
        await this.readNotifications(context, 'Não foi possível carregar as notificações. Tente novamente.')
      } finally {
        if (this.isCurrentNotificationContext(context)) this.loading = false
      }
    },

    async markAsRead(id: string) {
      await this.setNotificationHidden(id, true)
    },

    async restoreNotification(id: string) {
      await this.setNotificationHidden(id, false)
    },

    async setNotificationHidden(id: string, hidden: boolean) {
      if (this.notificationsDisposed) return
      const context = this.getNotificationContext()
      if (!id || this.pendingNotificationActions.includes(id)) return
      const source = hidden ? this.notificacoes : this.hiddenNotifications
      if (!source.some((item) => item.id === id)) return
      this.pendingNotificationActions.push(id)
      this.errorMessage = ''
      try {
        await this.$api.patch(`/manager/notifications/${encodeURIComponent(id)}`, { hidden })
        if (!this.isCurrentNotificationContext(context)) return
        await this.refreshAfterPreferenceChange(context)
      } catch (error) {
        if (!this.isCurrentNotificationContext(context)) return
        const status = this.getApiErrorStatus(error)
        if (status === 401 || status === 403) {
          this.revokeNotificationContext(context)
        } else if (status === 404) {
          this.clearNotifications()
          await this.refreshAfterPreferenceChange(context, false)
        } else {
          this.errorMessage = hidden
            ? 'Não foi possível ocultar a notificação. Ela continua disponível para tentar novamente.'
            : 'Não foi possível restaurar a notificação. Ela continua em Ocultas para tentar novamente.'
        }
      } finally {
        if (this.isCurrentNotificationContext(context)) {
          this.pendingNotificationActions = this.pendingNotificationActions.filter((item) => item !== id)
        }
      }
    },

    goBack() {
      this.$router.push('/manager')
    },
  },
})
</script>

<style scoped>
/* Resumo rápido de notificações */
.notif-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}

.notif-summary-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 14px 16px;
  background: var(--mt-surface);
  border: 1px solid var(--mt-border);
  border-radius: 14px;
  border-left: 4px solid var(--mt-border);
}

.notif-summary-item--danger {
  border-left-color: var(--mt-status-error);
}
.notif-summary-item--warn {
  border-left-color: var(--mt-status-warning);
}
.notif-summary-item--ok {
  border-left-color: var(--mt-status-success);
}

.notif-summary-value {
  font-size: 1.6rem;
  font-weight: 700;
  color: var(--mt-ink);
  line-height: 1;
}

.notif-summary-label {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--mt-text-muted);
  margin-top: 4px;
}

@media (max-width: 768px) {
  .notif-summary {
    grid-template-columns: repeat(2, 1fr);
  }
}

.tabs-container {
  box-shadow: none;
  background-color: var(--mt-surface-soft);
  border-radius: 12px;
}

.notification-card {
  border: 1px solid var(--mt-border);
  background-color: var(--mt-surface);
  border-radius: 12px;
}

.notification-card-clickable {
  cursor: pointer;
}

.notification-card__main,
.notification-card__copy {
  min-width: 0;
}

.notification-card__main {
  flex: 1 1 auto;
}

.notification-card__copy {
  flex: 1 1 auto;
}

.notification-heading {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
}

.notification-title {
  flex: 1 1 12rem;
  min-width: 0;
  overflow-wrap: anywhere;
  line-height: 1.35;
}

.notification-new-badge {
  flex: 0 0 auto;
}

.notification-card__content :deep(.v-chip) {
  max-width: 100%;
}

@media (max-width: 480px) {
  .notification-card {
    padding: 16px !important;
  }

  .notification-card__content {
    flex-wrap: wrap;
    gap: 8px;
  }

  .notification-card__main {
    width: 100%;
  }
}

.action-btn {
  color: white;
  border-radius: 8px;
}

.v-tab {
  text-transform: none !important;
  font-weight: 500;
  color: var(--mt-ink) !important;
}

.v-tab--selected {
  color: rgb(var(--v-theme-primary)) !important;
  font-weight: 600 !important;
  box-shadow: none;
}
</style>
