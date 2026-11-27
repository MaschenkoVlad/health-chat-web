<script setup lang="ts">
// This is static copy, not a connection check; no transport exists in Phase 1.
const connectionNotice = 'Chat is not connected yet. Messaging is unavailable.'
</script>

<template>
  <main class="chat-page">
    <header class="page-header">
      <h1 class="page-title">Health &amp; Beauty AI Assistant</h1>
      <p class="page-description">
        General information about health, skincare, beauty, nutrition, sleep and everyday wellbeing.
      </p>
    </header>

    <section class="chat-shell" aria-labelledby="conversation-heading">
      <header class="conversation-header">
        <h2 id="conversation-heading" class="conversation-heading">Conversation</h2>
        <p class="connection-label">Not connected</p>
      </header>

      <div class="conversation-empty">
        <p class="empty-title">No messages yet</p>
        <p class="empty-description">Your conversation will appear here.</p>
      </div>

      <form class="composer" aria-label="Message composer">
        <label class="message-label" for="message">Message</label>
        <textarea
          id="message"
          name="message"
          class="message-input"
          rows="3"
          placeholder="Write a message…"
          aria-describedby="connection-notice"
          disabled
        ></textarea>
        <div class="composer-footer">
          <p id="connection-notice" class="connection-notice">{{ connectionNotice }}</p>
          <button class="send-button" type="button" aria-describedby="connection-notice" disabled>
            Send
          </button>
        </div>
      </form>
    </section>

    <p class="information-note">For general information only. Not for diagnosis or treatment.</p>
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

.conversation-empty {
  display: flex;
  min-height: 18rem;
  flex-direction: column;
  justify-content: center;
  padding: 2rem 1.5rem;
  text-align: center;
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

.composer {
  padding: 1.5rem;
  border-top: 1px solid #e1e9e5;
}

.message-label {
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 600;
}

.message-input {
  display: block;
  width: 100%;
  padding: 0.75rem 1rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  resize: vertical;
}

.message-input:disabled {
  color: #50645e;
  background: #f6f8f7;
  cursor: not-allowed;
  opacity: 1;
}

.message-input::placeholder {
  color: #5c6d65;
  opacity: 1;
}

.composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1rem;
}

.connection-notice {
  margin: 0;
  color: #50645e;
  font-size: 0.875rem;
}

.send-button {
  min-height: 2.75rem;
  padding: 0.5rem 1.5rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  font-weight: 600;
}

.send-button:disabled {
  color: #50645e;
  background: #e3ece7;
  cursor: not-allowed;
  opacity: 1;
}

.information-note {
  margin: 1rem 0 0;
  color: #50645e;
  font-size: 0.875rem;
  text-align: center;
}

@media (max-width: 36rem) {
  .conversation-header,
  .composer {
    padding: 1rem;
  }

  .conversation-empty {
    min-height: 14rem;
  }

  .composer-footer {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
