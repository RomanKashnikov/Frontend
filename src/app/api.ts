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
export interface Catalog {
  groups: { id: number; name: string }[];
  subjects: { id: number; name: string }[];
  tasks: { id: number; subjectId: number; name: string; maxPoints: number }[];
  teachers: { id: number; firstName: string; lastName: string; groupIds: number[] }[];
}
export interface Queue {
  groupIds: number[];
  isClosed: boolean;
  id: number;
  title: string;
  subject: string;
  teacher: string;
  room: string;
  opensAt: string;
}
export interface Entry {
  id: number;
  taskId: number;
  queueId: number;
  studentId: number;
  joinedAt: string;
}
export interface Account {
  id?: number;
  firstName?: string;
  lastName?: string;
  middleName?: string;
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
  get userId(): number | null {
    if (this.account()?.id) return this.account()!.id!;
    try {
      const payload = this.token?.split('.')[1];
      if (!payload) return null;
      const data = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
      const id = Number(
        data['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] ?? data.sub,
      );
      return Number.isInteger(id) && id > 0 ? id : null;
    } catch {
      return null;
    }
  }
  get roleLabel() {
    return (
      (
        {
          Admin: 'Администратор',
          Student: 'Студент',
          Headman: 'Староста',
          SubHeadman: 'Заместитель старосты',
          Teacher: 'Преподаватель',
        } as Record<string, string>
      )[this.account()?.role || ''] || 'Пользователь'
    );
  }
  get studentRole() {
    return ['Student', 'Headman', 'SubHeadman'].includes(this.account()?.role || '');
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
  const secured =
    req.url.startsWith('/api/') &&
    !['/api/auth/login', '/api/auth/register', '/api/auth/groups'].includes(req.url);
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
    if (e.status === 403) return 'Недостаточно прав для этого действия.';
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
