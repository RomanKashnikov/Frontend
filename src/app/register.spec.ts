import { TestBed } from '@angular/core/testing';
import { Api } from './api';
import { Register } from './register';
describe('Регистрация',()=>{
 let form:Register;let post:ReturnType<typeof vi.fn>;
 beforeEach(()=>{post=vi.fn().mockResolvedValue({});TestBed.configureTestingModule({providers:[{provide:Api,useValue:{post}}]});form=TestBed.runInInjectionContext(()=>new Register());form.loading.set(false);form.groups.set([{id:1,name:'Группа'}]);});
 it('не отправляет несовпадающие пароли',async()=>{form.form.setValue({firstName:'Иван',lastName:'Иванов',middleName:'',passNumber:'123456',password:'test',confirmPassword:'other',groupId:1});await form.submit();expect(post).not.toHaveBeenCalled();});
 it('отправляет данные без роли и подтверждения пароля',async()=>{form.form.setValue({firstName:' Иван ',lastName:'Иванов',middleName:'',passNumber:'123456',password:'test',confirmPassword:'test',groupId:1});await form.submit();expect(post).toHaveBeenCalledWith('auth/register',{firstName:'Иван',lastName:'Иванов',middleName:'',passNumber:'123456',password:'test',groupId:1});expect(form.done()).toBe(true);expect(form.form.controls.password.value).toBe('');});
});
