import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { Auth, authInterceptor } from './api';
import { Login } from './login';
describe('Авторизация', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideRouter([{ path: 'login', component: Login }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });
  it('не отправляет пустую или некорректную форму', async () => {
    const f = TestBed.createComponent(Login);
    await f.componentInstance.submit();
    f.componentInstance.form.setValue({ passNumber: '123', password: 'pass' });
    await f.componentInstance.submit();
    http.expectNone('/api/auth/login');
    expect(f.componentInstance.form.invalid).toBe(true);
  });
  it('получает роль с сервера и добавляет токен к запросу профиля', async () => {
    const auth = TestBed.inject(Auth);
    const pending = auth.login('000000', 'test-password');
    const login = http.expectOne('/api/auth/login');
    expect(login.request.headers.has('Authorization')).toBe(false);
    login.flush({ token: 'test-token' });
    await Promise.resolve();
    const me = http.expectOne('/api/auth/me');
    expect(me.request.headers.get('Authorization')).toBe('Bearer test-token');
    me.flush({ passNumber: '000000', role: 'Admin' });
    await pending;
    expect(auth.admin).toBe(true);
  });
  it('сбрасывает сессию при истёкшем токене', async () => {
    sessionStorage.setItem('queue-token', 'expired');
    const auth = TestBed.inject(Auth);
    const pending = auth.restore();
    http
      .expectOne('/api/auth/me')
      .flush({ message: 'expired' }, { status: 401, statusText: 'Unauthorized' });
    expect(await pending).toBe(false);
    expect(auth.token).toBeNull();
    expect(auth.account()).toBeNull();
  });
});
