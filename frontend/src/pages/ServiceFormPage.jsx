import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { servicesApi } from '../api/services'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { ServiceForm } from '../components/ServiceForm'

/** /services/new and /services/:id/edit (admin only). */
export function ServiceFormPage() {
  const { id } = useParams()
  const editing = Boolean(id)
  const navigate = useNavigate()
  const [state, setState] = useState({ loading: editing, service: null, error: '' })

  useEffect(() => {
    if (!editing) return undefined
    let cancelled = false
    servicesApi
      .get(id)
      .then((service) => !cancelled && setState({ loading: false, service, error: '' }))
      .catch((e) => !cancelled && setState({ loading: false, service: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [id, editing])

  if (state.loading) return <FullPageSpinner />

  return (
    <main className="page">
      <Link className="back-link" to={editing ? `/services/${id}` : '/services'}>
        {editing ? 'Back to service' : 'Back to services'}
      </Link>
      <header className="page__header">
        <h1>{editing ? `Edit ${state.service?.name ?? 'service'}` : 'Add service'}</h1>
      </header>
      {state.error ? (
        <p role="alert" className="alert alert--error">
          {state.error}
        </p>
      ) : (
        <ServiceForm
          initial={state.service}
          submitLabel={editing ? 'Save changes' : 'Add service'}
          onCancel={() => navigate(editing ? `/services/${id}` : '/services')}
          onSubmit={async (input) => {
            const saved = editing ? await servicesApi.update(id, input) : await servicesApi.create(input)
            navigate(`/services/${saved.id}`, { replace: true })
          }}
        />
      )}
    </main>
  )
}
