import { describe, expect, it } from 'vitest';
import { homePathFor, NAV_GROUPS, navSectionsFor } from '../../src/app/nav';
import { ADMIN_ROUTES } from '../../src/app/routes';
import { can, ROLES } from '../../src/core/roles';

describe('navigation per role', () => {
  it('lists exactly the screens each role may open, in their groups', () => {
    for (const role of ROLES) {
      const listed = navSectionsFor([role]).flatMap(s => s.routes.map(r => r.path));
      const allowed = ADMIN_ROUTES.filter(r => !r.hidden && can([role], r.permission)).map(r => r.path);
      expect(new Set(listed), role).toEqual(new Set(allowed));
      for (const s of navSectionsFor([role])) {
        expect(s.routes.length).toBeGreaterThan(0);
        for (const r of s.routes) expect(r.group).toBe(s.group);
      }
    }
  });

  it('gives the administrator every group', () => {
    expect(navSectionsFor(['admin']).map(s => s.group)).toEqual([...NAV_GROUPS]);
  });

  it('keeps presenters to their programme screens', () => {
    const paths = navSectionsFor(['presenter']).flatMap(s => s.routes.map(r => r.path));
    expect(paths).toContain('rosters');
    expect(paths).not.toContain('people');
    expect(paths).not.toContain('payments');
    expect(navSectionsFor(['presenter']).map(s => s.group)).not.toContain('Administration');
  });

  it('combines the screens of several roles', () => {
    const one = navSectionsFor(['cover-editor']).flatMap(s => s.routes.map(r => r.path));
    const both = navSectionsFor(['cover-editor', 'treasurer']).flatMap(s => s.routes.map(r => r.path));
    expect(one).not.toContain('payments');
    expect(both).toContain('payments');
  });

  it('never lists hidden screens', () => {
    const hidden = { ...ADMIN_ROUTES[0], path: 'secret', hidden: true };
    const paths = navSectionsFor(['admin'], [...ADMIN_ROUTES, hidden]).flatMap(s => s.routes.map(r => r.path));
    expect(paths).not.toContain('secret');
  });

  it('chooses a home screen, or none for an account without roles', () => {
    expect(homePathFor(['door-volunteer'])).toBe('dashboard');
    expect(homePathFor([])).toBeNull();
  });
});
