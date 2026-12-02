import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { Auth } from './api';
import { Login } from './login';
import { Register } from './register';
import { Portal } from './portal';
const guard: CanActivateFn = async () => {
  const a = inject(Auth),
    r = inject(Router);
  return a.account() || (await a.restore()) ? true : r.createUrlTree(['/login']);
};
export const routes: Routes = [
  { path: 'login', component: Login },
  { path: 'register', component: Register },
  { path: 'students', pathMatch: 'full', redirectTo: 'directory' },
  ...['queues', 'entries', 'reports', 'directory', 'results'].map((path) => ({
    path,
    component: Portal,
    canActivate: [guard],
  })),
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: '**', redirectTo: 'queues' },
];
