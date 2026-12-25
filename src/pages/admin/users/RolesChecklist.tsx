import { ROLE_INFO, ROLES, tidyRoles, type Role } from '../../../core/roles';
import { CheckboxField } from '../../../ui';

/**
 * Every role as a checkbox, with its name and what it is for. An add-on role
 * sits under its main role: it can be ticked only with it, and unticking the
 * main role takes the add-on away too.
 */
export function RolesChecklist({ value, onChange, error, withAdmin = true }: {
  value: readonly Role[];
  onChange: (roles: Role[]) => void;
  error?: string | null;
  /** False for someone who may not make administrators. */
  withAdmin?: boolean;
}) {
  const toggle = (role: Role, on: boolean) => {
    const next = on ? [...value, role] : value.filter(r => r !== role);
    onChange(tidyRoles(next));
  };
  return (
    <fieldset className="space-y-3" aria-describedby={error ? 'roles-error' : undefined}>
      <legend className="field-label">Roles</legend>
      <p className="field-help">Tick every role this person needs.</p>
      {ROLES.filter(r => withAdmin || r !== 'admin').map(role => {
        const { label, description, addOnTo, jobs } = ROLE_INFO[role];
        const about = jobs?.length ? `${description} Also for: ${jobs.join(', ')}.` : description;
        const waiting = !!addOnTo && !value.includes(addOnTo);
        return (
          <div key={role} className={addOnTo ? 'ml-9' : undefined}>
            <CheckboxField
              label={<span className="font-semibold">{label}</span>}
              help={waiting ? `${about} Tick “${ROLE_INFO[addOnTo].label}” first.` : about}
              checked={value.includes(role) && !waiting}
              disabled={waiting}
              onChange={e => toggle(role, e.target.checked)}
            />
          </div>
        );
      })}
      {error && <p id="roles-error" role="alert" className="field-error">{error}</p>}
    </fieldset>
  );
}
