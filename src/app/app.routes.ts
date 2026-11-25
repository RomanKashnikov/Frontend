import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Auth } from './api';
import { Login } from './login';
import { Portal } from './portal';
const guard: CanActivateFn = async () => {
  const a = inject(Auth),
    r = inject(Router);
  return a.account() || (await a.restore()) ? true : r.createUrlTree(['/login']);
};
export const routes: Routes = [
  { path: 'login', component: Login },
  ...['queues', 'students', 'entries', 'reports'].map((path) => ({
    path,
    component: Portal,
    canActivate: [guard],
  })),
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: '**', redirectTo: 'queues' },
];
