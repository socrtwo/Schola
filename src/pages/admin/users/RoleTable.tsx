import { PERMISSIONS } from '../../../core/roles';
import { ROLE_INFO, ROLES } from '../../../core/roles';
import { PERMISSION_LABELS } from './permissionLabels';
import { TableBox } from '../../../ui';

/** "What each role can do", generated from the permission table in src/core/roles.ts. */
export function RoleTable() {
  return (
    <section aria-labelledby="role-table-title" className="space-y-3">
      <h2 id="role-table-title" className="text-xl font-bold text-gray-900">What each role can do</h2>
      <p className="text-base text-gray-700">
        A person can have several roles; they can then do everything any of their roles allows.
      </p>
      <TableBox className="card p-0">
        <table className="min-w-full text-left">
          <caption className="sr-only">Roles, what each is for, and what it allows</caption>
          <thead className="bg-gray-50">
            <tr>
              <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">Role</th>
              <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">What it is for</th>
              <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">What it allows</th>
            </tr>
          </thead>
          <tbody>
            {ROLES.map(role => {
              const info = ROLE_INFO[role];
              const everything = PERMISSIONS.every(p => info.permissions.includes(p));
              return (
                <tr key={role} className="border-t border-gray-200 align-top">
                  <th scope="row" className="px-4 py-3 text-base font-semibold text-gray-900 whitespace-nowrap">{info.label}</th>
                  <td className="px-4 py-3 text-base text-gray-800 min-w-[14rem]">{info.description}{info.jobs && <span className="block mt-1">Also for: {info.jobs.join(', ')}.</span>}</td>
                  <td className="px-4 py-3 text-base text-gray-800 min-w-[16rem]">
                    {everything ? (
                      <p>Everything</p>
                    ) : (
                      <ul className="list-disc pl-5 space-y-0.5">
                        {PERMISSIONS.filter(p => info.permissions.includes(p)).map(p => (
                          <li key={p}>{PERMISSION_LABELS[p]}</li>
                        ))}
                      </ul>
                    )}
                    {info.scope === 'own-offerings' && (
                      <p className="mt-1 font-semibold">Only for their own offerings.</p>
                    )}
                    {info.addOnTo && (
                      <p className="mt-1 font-semibold">Added to the {ROLE_INFO[info.addOnTo].label} role; does nothing on its own.</p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableBox>
    </section>
  );
}
