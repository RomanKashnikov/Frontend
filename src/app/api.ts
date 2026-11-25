import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom, catchError, throwError } from 'rxjs';
export interface Student {
  id: number;
  firstName: string;
  lastName: string;
  group: string;
}
export interface Queue {
  id: number;
  title: string;
  subject: string;
  teacher: string;
  room: string;
  opensAt: string;
}
export interface Entry {
  queueId: number;
  studentId: number;
  joinedAt: string;
}
export interface Account {
  passNumber: string;
  role: string;
}
@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  get<T>(p: string) {
    return firstValueFrom(this.http.get<T>('/api/' + p));
  }
  post<T>(p: string, b: unknown) {
    return firstValueFrom(this.http.post<T>('/api/' + p, b));
  }
  put<T>(p: string, b: unknown) {
    return firstValueFrom(this.http.put<T>('/api/' + p, b));
  }
  delete(p: string) {
    return firstValueFrom(this.http.delete<void>('/api/' + p));
  }
}
@Injectable({ providedIn: 'root' })
export class Auth {
  private api = inject(Api);
  private router = inject(Router);
  account = signal<Account | null>(null);
  get token() {
    return sessionStorage.getItem('queue-token');
  }
  get admin() {
    return this.account()?.role === 'Admin';
  }
  async restore() {
    if (!this.token) return false;
    try {
      this.account.set(await this.api.get<Account>('auth/me'));
      return true;
    } catch {
      this.logout();
      return false;
    }
  }
  async login(passNumber: string, password: string) {
    const r = await this.api.post<{ token: string }>('auth/login', { passNumber, password });
    sessionStorage.setItem('queue-token', r.token);
    try {
      this.account.set(await this.api.get<Account>('auth/me'));
    } catch (e) {
      this.logout();
      throw e;
    }
  }
  logout() {
    sessionStorage.removeItem('queue-token');
    this.account.set(null);
    void this.router.navigateByUrl('/login');
  }
}
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(Auth);
  const secured = req.url.startsWith('/api/') && !req.url.endsWith('/login');
  return next(
    secured && auth.token
      ? req.clone({ setHeaders: { Authorization: 'Bearer ' + auth.token } })
      : req,
  ).pipe(
    catchError((e) => {
      if (secured && e.status === 401) auth.logout();
      return throwError(() => e);
    }),
  );
};
export function message(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if ([0, 502, 504].includes(e.status))
      return 'Нет соединения с сервером. Проверьте, что backend запущен.';
    if (e.status === 403) return 'Нужны права администратора.';
    return (
      e.error?.message ||
      e.error?.detail ||
      (e.error?.errors
        ? Object.values(e.error.errors).flat().join(' ')
        : e.status === 409
          ? 'Такая запись уже существует или данные связаны с другими записями.'
          : e.status === 404
            ? 'Запись не найдена. Обновите данные.'
            : 'Не удалось выполнить запрос. Попробуйте ещё раз.')
    );
  }
  return e instanceof Error ? e.message : 'Не удалось выполнить действие.';
}
