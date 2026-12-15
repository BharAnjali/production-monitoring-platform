import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { validateServiceUrl } from '../utils/validation'
import { ServiceForm } from './ServiceForm'

function setup(onSubmit = vi.fn().mockResolvedValue({}), initial) {
  render(<ServiceForm initial={initial} submitLabel="Add service" onSubmit={onSubmit} onCancel={vi.fn()} />)
  return onSubmit
}

describe('validateServiceUrl', () => {
  it.each([
    ['', 'Enter the URL to check'],
    ['example.com', /full URL/],
    ['ftp://example.com', /http and https/],
    ['https://u:p@example.com', /user name and password/],
    ['https://api.example.com/health', ''],
  ])('%j', (input, expected) => {
    const result = validateServiceUrl(input)
    if (expected instanceof RegExp) expect(result).toMatch(expected)
    else expect(result).toBe(expected)
  })
})

describe('ServiceForm', () => {
  it('validates before calling the API', async () => {
    const onSubmit = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Add service' }))
    expect(screen.getByText(/Give the service a name/)).toBeInTheDocument()
    expect(screen.getByText('Enter the URL to check')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits trimmed values with the chosen environment', async () => {
    const onSubmit = setup()
    await userEvent.type(screen.getByLabelText('Name'), '  payments-api ')
    await userEvent.click(screen.getByLabelText('Staging'))
    await userEvent.type(screen.getByLabelText('URL to check'), ' https://api.example.com/health ')
    await userEvent.click(screen.getByLabelText('Monitor this service', { exact: false }))
    await userEvent.click(screen.getByRole('button', { name: 'Add service' }))
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'payments-api',
      environment: 'STAGING',
      url: 'https://api.example.com/health',
      description: null,
      monitoringEnabled: false,
    })
  })

  it('shows the SSRF refusal next to the URL field', async () => {
    const onSubmit = setup(
      vi.fn().mockRejectedValue({
        response: { status: 400, data: { message: 'This URL resolves to a private or internal address and cannot be monitored' } },
      }),
    )
    await userEvent.type(screen.getByLabelText('Name'), 'meta')
    await userEvent.type(screen.getByLabelText('URL to check'), 'http://169.254.169.254/')
    await userEvent.click(screen.getByRole('button', { name: 'Add service' }))
    const url = screen.getByLabelText('URL to check')
    expect(await screen.findByText(/private or internal address/)).toBeInTheDocument()
    expect(url).toHaveAttribute('aria-invalid', 'true')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('shows a duplicate-name conflict next to the name field', async () => {
    setup(vi.fn().mockRejectedValue({ response: { status: 409, data: { message: 'A service with this name already exists in this environment' } } }))
    await userEvent.type(screen.getByLabelText('Name'), 'payments-api')
    await userEvent.type(screen.getByLabelText('URL to check'), 'https://api.example.com/')
    await userEvent.click(screen.getByRole('button', { name: 'Add service' }))
    expect(await screen.findByText(/already exists/)).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true')
  })

  it('prefills when editing', () => {
    setup(undefined, { name: 'auth', environment: 'DEVELOPMENT', url: 'https://auth.example.com/', description: 'Login', monitoringEnabled: false })
    expect(screen.getByLabelText('Name')).toHaveValue('auth')
    expect(screen.getByLabelText('Development')).toBeChecked()
    expect(screen.getByLabelText('Monitor this service', { exact: false })).not.toBeChecked()
  })
})
