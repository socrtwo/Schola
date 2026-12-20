import { ROLE_INFO, ROLES, type Role } from '../../../core/roles';
import { CheckboxField } from '../../../ui';

/** Every role as a checkbox, with its name and what it is for. */
export function RolesChecklist({ value, onChange, error }: {
  value: readonly Role[];
  onChange: (roles: Role[]) => void;
  error?: string | null;
}) {
  const toggle = (role: Role, on: boolean) => {
    const next = on ? [...value, role] : value.filter(r => r !== role);
    onChange(ROLES.filter(r => next.includes(r)));
  };
  return (
    <fieldset className="space-y-3" aria-describedby={error ? 'roles-error' : undefined}>
      <legend className="field-label">Roles</legend>
      <p className="field-help">Tick every role this person needs.</p>
      {ROLES.map(role => (
        <CheckboxField
          key={role}
          label={<span className="font-semibold">{ROLE_INFO[role].label}</span>}
          help={ROLE_INFO[role].description}
          checked={value.includes(role)}
          onChange={e => toggle(role, e.target.checked)}
        />
      ))}
      {error && <p id="roles-error" role="alert" className="field-error">{error}</p>}
    </fieldset>
  );
}
