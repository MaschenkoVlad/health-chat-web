import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import AccountPanel from '../AccountPanel.vue'
import { validPassword } from '../auth.api'
enableAutoUnmount(afterEach)
function setup() {
  const authenticate = vi.fn().mockResolvedValue(true)
  const wrapper = mount(AccountPanel, {
    attachTo: document.body,
    props: {
      state: { status: 'guest' },
      isAuthPending: false,
      error: '',
      logoutUnconfirmed: false,
      authenticate,
    },
  })
  return { wrapper, authenticate }
}
describe('typed account forms', () => {
  it('focuses first validation error and never trims Unicode passwords or sends confirmation', async () => {
    const { wrapper, authenticate } = setup()
    await wrapper.get('button:nth-of-type(2)').trigger('click')
    await wrapper.get('form').trigger('submit')
    expect(document.activeElement).toBe(wrapper.get('#account-email').element)
    const password = '  🧴'.repeat(5)
    expect(validPassword(password)).toBe(true)
    expect(validPassword('🧴'.repeat(14))).toBe(false)
    expect(validPassword('🧴'.repeat(128))).toBe(true)
    expect(validPassword('🧴'.repeat(129))).toBe(false)
    await wrapper.get('#account-email').setValue(' DEMO@EXAMPLE.TEST ')
    await wrapper.get('#account-password').setValue(password)
    await wrapper.get('#account-password-confirmation').setValue('mismatch')
    await wrapper.get('form').trigger('submit')
    expect(document.activeElement).toBe(wrapper.get('#account-password-confirmation').element)
    expect(authenticate).not.toHaveBeenCalled()
    await wrapper.get('#account-password-confirmation').setValue(password)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(authenticate).toHaveBeenCalledExactlyOnceWith('register', {
      email: 'demo@example.test',
      password,
    })
    expect(wrapper.find('input[type=password]').exists()).toBe(false)
  })
  it('clears passwords on switching and closing and prevents duplicate submits', async () => {
    const { wrapper, authenticate } = setup()
    await wrapper.get('button').trigger('click')
    await wrapper.get('#account-password').setValue('synthetic password')
    await wrapper.get('button:nth-of-type(2)').trigger('click')
    expect(wrapper.get<HTMLInputElement>('#account-password').element.value).toBe('')
    await wrapper.get('#account-password').setValue('synthetic password')
    const close = wrapper.findAll('button').find((b) => b.text() === 'Close')
    await close?.trigger('click')
    await wrapper.get('button').trigger('click')
    expect(wrapper.get<HTMLInputElement>('#account-password').element.value).toBe('')
    await wrapper.setProps({ isAuthPending: true })
    await wrapper.get('form').trigger('submit')
    expect(authenticate).not.toHaveBeenCalled()
    expect(wrapper.get('#account-password').attributes('autocomplete')).toBe('current-password')
  })
})
