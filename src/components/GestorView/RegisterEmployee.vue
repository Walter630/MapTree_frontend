<template>
  <v-container fluid class="page-shell py-8">
    <PageHeader
      title="Convidar funcionário"
      subtitle="Envie um convite para a pessoa entrar na equipe da sua empresa."
      :breadcrumbs="[
        { text: 'Meu Painel', to: '/manager' },
        { text: 'Funcionários', to: '/manager/employees' },
        { text: '#ConvidarFuncionário' },
      ]"
    />

    <v-card class="mx-auto invitation-card" elevation="0">
      <v-card-item class="pb-2">
        <template #prepend>
          <v-avatar color="green-lighten-5" size="48">
            <v-icon color="green-darken-2">mdi-email-plus-outline</v-icon>
          </v-avatar>
        </template>
        <v-card-title>Convide alguém para sua empresa</v-card-title>
        <v-card-subtitle>
          A pessoa cria a própria conta com este e-mail, confirma o endereço e aceita o convite.
        </v-card-subtitle>
      </v-card-item>

      <v-divider />

      <v-form v-model="valid" class="pa-6" @submit.prevent="registrar">
        <v-alert
          v-if="feedback.message"
          :type="feedback.type"
          variant="tonal"
          role="status"
          aria-live="polite"
          class="mb-5"
        >
          {{ feedback.message }}
        </v-alert>

        <v-text-field
          v-model="email"
          type="email"
          label="E-mail do funcionário *"
          placeholder="pessoa@empresa.com.br"
          prepend-inner-icon="mdi-email-outline"
          autocomplete="email"
          variant="outlined"
          :rules="[rules.required, rules.email]"
          required
        />

        <div class="invitation-form-actions d-flex flex-wrap justify-end ga-3 mt-2">
          <v-btn variant="outlined" type="button" @click="cancelForm">Cancelar</v-btn>
          <v-btn
            color="green-darken-2"
            type="submit"
            :loading="inviting"
            :disabled="!valid || inviting"
            :aria-busy="inviting"
            class="invitation-submit"
            prepend-icon="mdi-email-send-outline"
          >
            Enviar convite
          </v-btn>
        </div>
      </v-form>
    </v-card>
  </v-container>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '@/components/shared/PageHeader.vue'
import { getApiErrorMessage } from '@/utils/apiError'

interface InvitationResponse {
  expiresAt?: string
}

interface InvitationError {
  response?: {
    data?: {
      message?: string | string[]
    }
  }
}

export default defineComponent({
  name: 'CadastroFuncionario',
  components: { PageHeader },

  setup() {
    return { router: useRouter() }
  },

  data() {
    return {
      valid: false,
      email: '',
      inviting: false,
      feedback: {
        message: '',
        type: 'success' as 'success' | 'error',
      },
      rules: {
        required: (value: string) => !!value?.trim() || 'Informe o e-mail do funcionário.',
        email: (value: string) =>
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) || 'Informe um e-mail válido.',
      },
    }
  },

  methods: {
    async registrar() {
      const normalizedEmail = this.email.trim().toLowerCase()
      if (this.inviting) return
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        this.valid = false
        this.feedback = { message: 'Informe um e-mail válido para enviar o convite.', type: 'error' }
        return
      }

      this.inviting = true
      this.feedback.message = ''
      try {
        const response = await this.$api.post<InvitationResponse>('/organizations/invitations', {
          email: normalizedEmail,
        })
        const expiration = response.data?.expiresAt
        const expirationMessage = expiration
          ? ` O convite expira em ${new Date(expiration).toLocaleDateString('pt-BR')}.`
          : ''
        this.feedback = {
          message: `Convite enviado para ${normalizedEmail}.${expirationMessage} A pessoa precisa criar ou acessar a própria conta, confirmar este e-mail e aceitar o convite.`,
          type: 'success',
        }
        this.email = ''
      } catch (error) {
        const serverMessage = (error as InvitationError).response?.data?.message
        const message = Array.isArray(serverMessage) ? serverMessage.join(' ') : serverMessage
        this.feedback = {
          message: message || getApiErrorMessage(error, 'Não foi possível enviar o convite. Tente novamente.'),
          type: 'error',
        }
      } finally {
        this.inviting = false
      }
    },

    cancelForm() {
      this.email = ''
      void this.router.push('/manager/employees')
    },
  },
})
</script>

<style scoped>
.invitation-card {
  max-width: 760px;
  border: 1px solid var(--mt-border);
  border-radius: 18px;
  background: var(--mt-surface);
}

.invitation-submit {
  position: relative;
  min-width: 190px;
}

.invitation-submit :deep(.v-btn__content) {
  position: relative;
  justify-content: center;
  width: 100%;
  padding-inline: 25px;
  text-align: center;
}

.invitation-submit :deep(.v-btn__prepend) {
  position: absolute;
  left: 0;
  margin: 0;
}

@media (max-width: 480px) {
  .invitation-form-actions {
    width: 100%;
  }

  .invitation-form-actions :deep(.v-btn) {
    flex: 1 1 100%;
  }

  .invitation-submit {
    min-width: 0;
  }
}
</style>
