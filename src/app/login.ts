import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Auth, message } from './api';
import { Brand } from './brand';
@Component({
  imports: [ReactiveFormsModule, Brand, RouterLink],
  template: ` <div class="login-page">
    <main class="login-main login-centered">
      <header class="login-heading">
        <app-brand />
        <h1>Электронные очереди</h1>
      </header>
      <section class="login-card" aria-label="Вход в систему">
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <label for="pass">Номер пропуска</label
          ><input
            id="pass"
            formControlName="passNumber"
            inputmode="numeric"
            autocomplete="username"
            maxlength="6"
            placeholder="6 цифр"
            [attr.aria-invalid]="invalid('passNumber')"
          />
          @if (invalid('passNumber')) {
            <small class="field-error">Введите номер пропуска из 6 цифр.</small>
          }
          <label for="password">Пароль</label
          ><input
            id="password"
            formControlName="password"
            type="password"
            autocomplete="current-password"
            placeholder="Введите пароль"
            [attr.aria-invalid]="invalid('password')"
          />
          @if (invalid('password')) {
            <small class="field-error">Введите пароль.</small>
          }
          @if (error()) {
            <div class="notice error" role="alert">{{ error() }}</div>
          }
          <button class="primary login-button" [disabled]="busy()">
            {{ busy() ? 'Входим…' : 'Войти' }} <span>→</span>
          </button>
        </form>
        <a class="registration-link" routerLink="/register">Создать аккаунт</a>
      </section>
    </main>
    <footer>
      <span>РГУ нефти и газа (НИУ) имени И. М. Губкина</span
      ><span>Учебный проект · {{ year }}</span>
    </footer>
  </div>`,
})
export class Login {
  private fb = inject(FormBuilder);
  private auth = inject(Auth);
  private router = inject(Router);
  year = new Date().getFullYear();
  busy = signal(false);
  error = signal('');
  form = this.fb.nonNullable.group({
    passNumber: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
    password: ['', Validators.required],
  });
  invalid(n: 'passNumber' | 'password') {
    const c = this.form.controls[n];
    return c.touched && c.invalid;
  }
  async submit() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const v = this.form.getRawValue();
      await this.auth.login(v.passNumber, v.password);
      await this.router.navigateByUrl('/queues');
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
