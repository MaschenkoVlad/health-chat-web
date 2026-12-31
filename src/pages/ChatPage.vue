<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { useSession } from '@/features/auth/useSession'
import AccountPanel from '@/features/auth/AccountPanel.vue'
import ConversationPanel from '@/features/conversations/ConversationPanel.vue'
import { useSavedChats } from '@/features/chat/composables/useSavedChats'
import { chatApi } from '@/features/chat/api/chat.api'
import ChatInput from '@/features/chat/components/ChatInput.vue'
import MessageList from '@/features/chat/components/MessageList.vue'
import ModelSelector from '@/features/chat/components/ModelSelector.vue'
import { useChat } from '@/features/chat/composables/useChat'
import { MAX_MESSAGE_LENGTH } from '@/features/chat/types'

const session = useSession()
const { state: sessionState, isAuthPending, error: sessionError, logoutUnconfirmed } = session
const authenticated = computed(() => sessionState.value.status === 'authenticated')
const chat = useChat(chatApi, {
  useGuestContext: () => sessionState.value.status === 'guest',
  canSend: () =>
    sessionState.value.status === 'guest' || (authenticated.value && saved.canSend.value),
  submission: (request, turnId) => {
    if (authenticated.value) return saved.submission(request, turnId)
    if (sessionState.value.status !== 'guest') return
    return {
      send: (signal, onEvent) => chatApi.streamMessage(request, signal, onEvent),
      settled: () => {},
    }
  },
})
const saved = useSavedChats(session.authorize, chat)
const {
  summaries,
  active,
  cursor,
  olderTurnsBefore,
  loadingList,
  loadingTurns,
  mutating,
  error: savedError,
  unresolved,
  canNavigate,
  needsReload,
} = saved
watch(
  session.sessionVersion,
  () => {
    saved.reset()
  },
  { flush: 'sync' },
)
watch(
  () => sessionState.value.status,
  (status, _previous, onCleanup) => {
    if (status !== 'authenticated') return
    void saved.loadList()
    onCleanup(saved.reset)
  },
)
const composerDisabled = computed(
  () =>
    !chat.canUseModel.value ||
    (sessionState.value.status !== 'guest' && !(authenticated.value && saved.canSend.value)),
)

// One display-history owner serves guest and saved chats; destructured refs stay reactive.
const {
  draft,
  selectedModelId,
  messages,
  models,
  hasCatalog,
  canUseModel,
  canClear,
  isEmpty,
  contextPairCount,
  isLoadingModels,
  isPending,
  isDelivering,
  isCancelled,
  catalogError,
  error,
  isOffline,
  loadModels,
  sendMessage,
  clearChat,
  stopGeneration,
} = chat

const composer = useTemplateRef<InstanceType<typeof ChatInput>>('composer')
function clearConversation() {
  clearChat()
  composer.value?.focus()
}
</script>

<template>
  <main class="chat-page">
    <header class="page-header">
      <h1 class="page-title">Health &amp; Beauty AI Assistant</h1>
      <p class="page-description">
        General information about health, skincare, beauty, nutrition, sleep and everyday wellbeing.
      </p>
      <p class="information-note">For general information only. Not for diagnosis or treatment.</p>
      <p class="development-note">
        Development: use synthetic examples only. Do not enter personal health information.
      </p>
    </header>

    <AccountPanel
      :state="sessionState"
      :is-auth-pending="isAuthPending"
      :error="sessionError"
      :logout-unconfirmed="logoutUnconfirmed"
      :authenticate="session.authenticate"
      @logout="session.logout"
      @restore="session.restore"
      @guest="session.continueAsGuest"
      @check="session.checkIdentity"
    />
    <section class="chat-shell" aria-labelledby="conversation-heading">
      <ConversationPanel
        v-if="authenticated"
        :items="summaries"
        :active="active"
        :disabled="!canNavigate"
        :reading="loadingTurns"
        :revision-ready="!needsReload"
        :loading="loadingList"
        :more="cursor !== null"
        @select="saved.select"
        @create="saved.mutate('create')"
        @rename="saved.mutate('rename', $event)"
        @delete="saved.mutate('delete')"
        @more="saved.loadList(true)"
        @reload="saved.loadList()"
      />
      <header class="conversation-header">
        <h2 id="conversation-heading" class="conversation-heading">
          {{ active?.title ?? 'Conversation' }}
        </h2>
        <p class="connection-label">
          {{ authenticated ? 'Saved account chat' : 'Temporary AI chat' }}
        </p>
        <button
          v-if="sessionState.status === 'guest'"
          class="clear-button"
          type="button"
          :disabled="!canClear"
          @click="clearConversation"
        >
          Clear conversation
        </button>
      </header>

      <div class="model-panel">
        <ModelSelector
          v-model="selectedModelId"
          :options="models"
          :disabled="isPending || !canUseModel"
        />
        <div class="catalog-status" role="status" aria-live="polite" aria-atomic="true">
          <p v-if="isLoadingModels">Loading models…</p>
          <p v-else-if="catalogError" class="error-text">
            Could not load models. {{ catalogError.message }}
          </p>
          <p v-else-if="!hasCatalog">Load the available models to send a message.</p>
          <p v-else-if="models.length === 0">
            No models are configured. Configure a provider on the backend, then refresh.
          </p>
          <p v-else>
            Model changes apply to future messages. Availability is checked when you send.
          </p>
        </div>
        <button
          class="catalog-button"
          type="button"
          :disabled="isLoadingModels || isPending"
          @click="loadModels"
        >
          {{ catalogError ? 'Retry models' : hasCatalog ? 'Refresh models' : 'Load models' }}
        </button>
      </div>

      <p v-if="!authenticated" class="context-note">
        Uses up to 4 recent successful exchanges; older messages may not be included.
        {{ contextPairCount }} exchange(s) available for the next send; the server may include
        fewer.
      </p>
      <p class="context-note">
        On Send, included previous exchanges are sent to the selected cloud provider, including
        after switching models. Switching alone sends nothing. Refusals, clarifications, safety
        guidance, failed and interrupted turns are excluded; after a clarification, restate your
        question.
      </p>
      <p v-if="!authenticated" class="context-note">
        Guest conversation is not saved by this app. Clear removes it locally and stops waiting;
        provider processing may continue after Stop or Clear. A new send may consume additional
        quota.
      </p>
      <p v-if="isOffline" class="offline-note" role="status">
        Your browser reports that you are offline. AI replies need a connection; this hint does not
        confirm server reachability.
      </p>

      <template v-if="authenticated">
        <p class="context-note">
          The server builds context from up to four successful saved exchanges, including older
          pages and across model changes. Stop may race with saving; a reload checks for a committed
          reply.
        </p>
        <p v-if="savedError" class="context-note error-text" role="alert">{{ savedError }}</p>
        <p v-if="loadingTurns || mutating" class="context-note" role="status">
          Updating saved conversation…
        </p>
        <p v-if="unresolved" class="context-note" role="status">
          Delivery is incomplete. A missing result on reload is inconclusive. Reload manually later
          or dismiss this local attempt. Generation is never retried automatically.
        </p>
        <button
          v-if="active"
          class="catalog-button"
          type="button"
          :disabled="isPending || loadingTurns || mutating"
          @click="saved.loadTurns()"
        >
          {{ needsReload ? 'Reload saved chat before sending' : 'Reload saved chat' }}
        </button>
        <button
          v-if="unresolved"
          class="catalog-button"
          type="button"
          :disabled="isPending || loadingTurns"
          @click="saved.dismissIncomplete"
        >
          Dismiss incomplete attempts locally
        </button>
        <button
          v-if="olderTurnsBefore !== null"
          class="catalog-button"
          type="button"
          :disabled="isPending || loadingTurns || mutating"
          @click="saved.loadTurns(true)"
        >
          Load older messages
        </button>
      </template>
      <MessageList :messages="messages">
        <template #empty>
          <p class="empty-title">No messages yet</p>
          <p class="empty-description">
            Try a synthetic question, such as “What is a moisturizer?”
          </p>
        </template>
      </MessageList>

      <div class="reply-status" role="status" aria-live="polite" aria-atomic="true">
        <p v-if="isPending">
          {{ isDelivering ? 'Delivering reviewed response…' : 'Waiting for a reviewed response…' }}
        </p>
        <p v-else-if="isCancelled">Response stopped. Any partial text is incomplete.</p>
        <p v-else-if="error" class="error-text">
          Response failed. Review the error beside your message; you can send a new message.
        </p>
        <p v-else-if="!isEmpty">Response received.</p>
        <p v-else-if="authenticated">Choose a saved chat or create a new one.</p>
        <p v-else>Temporary guest chat. Clearing or reloading removes all messages.</p>
      </div>
      <ChatInput
        ref="composer"
        v-model="draft"
        :pending="isPending"
        :disabled="composerDisabled"
        :max-length="MAX_MESSAGE_LENGTH"
        @submit="sendMessage"
        @stop="stopGeneration"
      />
    </section>
  </main>
</template>

<style scoped>
.chat-page {
  width: min(100% - 2rem, 54rem);
  margin-inline: auto;
  padding-block: clamp(2rem, 6vw, 4rem) 2rem;
}

.page-header {
  margin-bottom: 2rem;
}

.page-title {
  margin: 0;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  line-height: 1.2;
  letter-spacing: -0.035em;
}

.page-description {
  max-width: 64ch;
  margin: 1rem 0 0;
  color: #50645e;
}

.chat-shell {
  overflow: hidden;
  border: 1px solid #d4e1db;
  border-radius: 1rem;
  background: #fff;
}

.conversation-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  border-bottom: 1px solid #e1e9e5;
}

.conversation-heading {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.connection-label {
  margin: 0;
  padding: 0.25rem 0.75rem;
  border-radius: 2rem;
  color: #50645e;
  background: #edf3f0;
  font-size: 0.875rem;
}

.reply-status {
  padding: 0 1.5rem 1rem;
  color: #50645e;
  font-size: 0.875rem;
}

.reply-status p {
  margin: 0;
}

.empty-title {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
}

.empty-description {
  margin: 0.5rem 0 0;
  color: #50645e;
}

.information-note {
  margin: 1rem 0 0;
  color: #50645e;
  font-size: 0.875rem;
  text-align: center;
}

.model-panel {
  padding: 1rem 1.5rem;
  border-bottom: 1px solid #e1e9e5;
}
.catalog-status,
.context-note,
.offline-note {
  color: #50645e;
  font-size: 0.875rem;
}
.context-note,
.offline-note {
  margin: 1rem 1.5rem;
}
.development-note {
  padding: 0.75rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  background: #e0f0e9;
}
.error-text {
  color: #a12d25;
}
.clear-button,
.catalog-button {
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  font-weight: 600;
  cursor: pointer;
  color: #203b34;
  background: #fff;
}
.clear-button:disabled,
.catalog-button:disabled {
  color: #50645e;
  background: #e3ece7;
  cursor: not-allowed;
}
@media (max-width: 36rem) {
  .conversation-header,
  .model-panel {
    padding: 1rem;
  }
  .context-note,
  .offline-note {
    margin-inline: 1rem;
  }
}
</style>
