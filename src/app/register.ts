import { Component, inject, signal, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, message } from './api';
import { Brand } from './brand';
@Component({
  imports: [ReactiveFormsModule, RouterLink, Brand],
  template: ` <div class="login-page">
    <main class="login-main login-centered">
      <header class="login-heading">
        <app-brand />
        <h1>Регистрация</h1>
      </header>
      <section class="login-card" aria-label="Регистрация студента">
        @if (done()) {
          <div class="notice success" role="status">
            Аккаунт создан. Войдите с вашим номером пропуска и паролем.
          </div>
          <a class="registration-link" routerLink="/login">Перейти ко входу</a>
        } @else {
          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            @for (
              field of [
                ['lastName', 'Фамилия'],
                ['firstName', 'Имя'],
                ['middleName', 'Отчество (необязательно)'],
                ['passNumber', 'Номер пропуска'],
                ['password', 'Пароль'],
                ['confirmPassword', 'Повторите пароль'],
              ];
              track field[0]
            ) {
              <label [for]="field[0]">{{ field[1] }}</label><input
                [id]="field[0]"
                [formControlName]="field[0]"
                [type]="field[0].includes('assword') ? 'password' : 'text'"
                [attr.autocomplete]="
                  field[0].includes('assword')
                    ? 'new-password'
                    : field[0] === 'passNumber'
                      ? 'username'
                      : 'off'
                "
                [attr.inputmode]="field[0] === 'passNumber' ? 'numeric' : null"
                [attr.maxlength]="field[0] === 'passNumber' ? 6 : null"
                [attr.aria-invalid]="invalid(field[0])"
              />
              @if (invalid(field[0])) {
                <small class="field-error">{{
                  field[0] === 'passNumber' ? 'Введите 6 цифр.' : 'Заполните поле.'
                }}</small>
              }
            }
            @if (form.controls.confirmPassword.touched && form.hasError('mismatch')) {
              <small class="field-error">Пароли не совпадают.</small>
            }
            <label for="groupId">Группа</label
            ><select id="groupId" formControlName="groupId">
              <option [ngValue]="0">
                {{ loading() ? 'Загружаем группы…' : 'Выберите группу' }}
              </option>
              @for (g of groups(); track g.id) {
                <option [ngValue]="g.id">{{ g.name }}</option>
              }
            </select>
            @if (invalid('groupId')) {
              <small class="field-error">Выберите группу.</small>
            }
            @if (!loading() && !groups().length) {
              <p class="hint">Группы пока недоступны.</p>
              <button class="ghost" type="button" (click)="loadGroups()">Повторить загрузку</button>
            }
            @if (error()) {
              <div class="notice error" role="alert">{{ error() }}</div>
            }
            <button
              class="primary login-button"
              [disabled]="busy() || loading() || !groups().length"
            >
              {{ busy() ? 'Создаём аккаунт…' : 'Зарегистрироваться' }}
            </button>
          </form>
          <a class="registration-link" routerLink="/login">Уже есть аккаунт? Войти</a>
        }
      </section>
    </main>
  </div>`,
})
export class Register implements OnInit {
  private fb = inject(FormBuilder);
  private api = inject(Api);
  groups = signal<{ id: number; name: string }[]>([]);
  loading = signal(true);
  busy = signal(false);
  error = signal('');
  done = signal(false);
  form = this.fb.nonNullable.group(
    {
      firstName: ['', [Validators.required, Validators.pattern(/\S/)]],
      lastName: ['', [Validators.required, Validators.pattern(/\S/)]],
      middleName: [''],
      passNumber: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
      password: ['', [Validators.required, Validators.pattern(/\S/)]],
      confirmPassword: ['', Validators.required],
      groupId: [0, Validators.min(1)],
    },
    {
      validators: (control) =>
        control.get('password')?.value === control.get('confirmPassword')?.value
          ? null
          : { mismatch: true },
    },
  );
  ngOnInit() {
    void this.loadGroups();
  }
  async loadGroups() {
    this.loading.set(true);
    this.error.set('');
    try {
      this.groups.set(await this.api.get<{ id: number; name: string }[]>('auth/groups'));
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.loading.set(false);
    }
  }
  invalid(key: string) {
    const c = this.form.get(key);
    return !!c?.touched && c.invalid;
  }
  async submit() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.loading() || !this.groups().length) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const { confirmPassword, ...v } = this.form.getRawValue();
      await this.api.post('auth/register', {
        ...v,
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        middleName: v.middleName.trim(),
      });
      this.form.reset();
      this.done.set(true);
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
