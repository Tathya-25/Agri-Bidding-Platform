import React, { useId } from 'react';
import { cn } from '../../utils/cn';

const controlClass =
  'w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-shadow';

const labelClass = 'block text-sm font-medium text-neutral-700 mb-1';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
}

export const Select = ({ label, className, children, ...props }: SelectProps) => {
  const id = useId();
  return (
    <div className="w-full">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} className={cn(controlClass, 'h-10', className)} {...props}>
        {children}
      </select>
    </div>
  );
};

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
}

export const Textarea = ({ label, className, rows = 3, ...props }: TextareaProps) => {
  const id = useId();
  return (
    <div className="w-full">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <textarea id={id} rows={rows} className={cn(controlClass, className)} {...props} />
    </div>
  );
};
