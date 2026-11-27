import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import App from '@/app/App.vue'

enableAutoUnmount(afterEach)

describe('Application shell', () => {
  it('renders the empty conversation with labeled, disabled messaging controls', () => {
    const wrapper = mount(App)

    expect(wrapper.get('h1').text()).toBe('Health & Beauty AI Assistant')
    expect(wrapper.get('section[aria-labelledby="conversation-heading"]').text()).toContain(
      'No messages yet',
    )
    expect(wrapper.get('#conversation-heading').text()).toBe('Conversation')

    const input = wrapper.get('textarea')
    const sendButton = wrapper.get('button')
    const notice = wrapper.get('#connection-notice')

    expect(wrapper.get('label').attributes('for')).toBe(input.attributes('id'))
    expect(wrapper.get('label').text()).toBe('Message')
    expect(input.element.disabled).toBe(true)
    expect(input.element.value).toBe('')
    expect(sendButton.element.disabled).toBe(true)
    expect(sendButton.text()).toBe('Send')
    expect(input.attributes('aria-describedby')).toBe(notice.attributes('id'))
    expect(sendButton.attributes('aria-describedby')).toBe(notice.attributes('id'))
    expect(notice.text()).toBe('Chat is not connected yet. Messaging is unavailable.')
  })
})
